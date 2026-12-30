import { inspectNewsMedia } from "../../services/newsMedia";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import webpush from "web-push";
import { prisma } from "../../lib/prisma";
import { listTestPushes } from "../../lib/testPushSink";
import {
  acquireGlobalTestLock,
  GLOBAL_TEST_LOCK,
  GLOBAL_TEST_LOCK_TIMEOUT_MS,
  uniqueEmail,
  useVapidEnv,
} from "../../__tests__/helpers";
import { approvalDigest, prepareMaterial, publicationDigest } from "../../services/newsEditorial";
import {
  publishNews,
  publicationStatus,
  exportArticle,
  attachNewsVideo,
} from "../../services/newsPublication";
import { syncNews } from "../syncNews";
import { LEGACY_NEWS_FILES } from "./legacyNewsFiles";
import { listNews, findArticle } from "../../services/news";
import type { NewsPackage } from "../../types";

describe("news publication", () => {
  useVapidEnv(webpush.generateVAPIDKeys());
  const tutor = randomUUID(),
    other = randomUUID(),
    student = randomUUID();
  const keys = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  let unlock: () => Promise<void>;
  let dir: string;
  const previous = process.env.NEWS_VIDEO_DIR;
  const draft = {
    version: "test-demo",
    releaseDate: "2020-01-02",
    title: "Уроки",
    summary: "Выберите время.",
    content: "Откройте расписание.",
    push: { title: "Новое", body: "Проверьте время." },
  };
  const prepare = async (version: string) => {
    const material = await prepareMaterial({ ...draft, version });
    return {
      ...material,
      approval: {
        decision: "send" as const,
        approvedAt: new Date().toISOString(),
        digest: approvalDigest(material, "send"),
      },
    };
  };
  const publish = (item: NewsPackage, update = false) =>
    publishNews(item, item.draft.version, publicationDigest(item), update);
  const subscribe = async (
    key: string,
    owner: { userId: string } | { studentUserId: string },
    newsProtocol = 1
  ) => {
    const dh = createECDH("prime256v1");
    return prisma.pushSubscription.create({
      data: {
        ...owner,
        newsProtocol: "userId" in owner ? newsProtocol : 0,
        bindingEpoch: "userId" in owner && newsProtocol === 1 ? new Date() : null,
        endpoint: "http://localhost:3001/api/__test__/push-sink/" + key,
        p256dh: dh.generateKeys().toString("base64url"),
        auth: randomBytes(16).toString("base64url"),
      },
    });
  };
  const audienceIds = async () =>
    (
      await prisma.pushSubscription.findMany({
        where: {
          channel: "WEB_PUSH",
          userId: { not: null },
          studentUserId: null,
          newsProtocol: 1,
          bindingEpoch: { not: null },
          user: { reminderSettings: { newsNotificationsEnabled: true } },
        },
        orderBy: { id: "asc" },
        select: { id: true },
      })
    ).map(({ id }) => id);
  const deliveryIds = async (newsId: string) =>
    (
      await prisma.newsDelivery.findMany({
        where: { newsId },
        orderBy: { subscriptionId: "asc" },
        select: { subscriptionId: true },
      })
    ).map(({ subscriptionId }) => subscriptionId);

  beforeAll(async () => {
    unlock = await acquireGlobalTestLock(GLOBAL_TEST_LOCK.NEWS);
    await prisma.newsItem.deleteMany();
    await prisma.user.createMany({
      data: [tutor, other].map((id) => ({
        id,
        email: uniqueEmail(),
        password: "hash",
        name: "Тест",
      })),
    });
    await prisma.studentUser.create({
      data: { id: student, email: uniqueEmail(), password: "hash", name: "Ученик" },
    });
    await prisma.reminderSettings.create({
      data: { userId: tutor, newsNotificationsEnabled: true },
    });
    await prisma.reminderSettings.create({
      data: { userId: other, newsNotificationsEnabled: false },
    });
  }, GLOBAL_TEST_LOCK_TIMEOUT_MS);
  beforeEach(() => {
    dir = mkdtempSync(resolve(tmpdir(), "news-release-"));
    process.env.NEWS_VIDEO_DIR = dir;
  });
  afterEach(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.NEWS_VIDEO_DIR;
    else process.env.NEWS_VIDEO_DIR = previous;
    await prisma.pushSubscription.deleteMany({
      where: { OR: [{ userId: { in: [tutor, other] } }, { studentUserId: student }] },
    });
    await prisma.newsItem.deleteMany();
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [tutor, other] } } });
    await prisma.studentUser.deleteMany({ where: { id: student } });
    await unlock();
  });

  it("publishes once under contention and sends only to both eligible test devices", async () => {
    const baseline = await audienceIds();
    const first = await subscribe(keys[0], { userId: tutor });
    const second = await subscribe(keys[1], { userId: tutor });
    await subscribe(keys[2], { userId: other });
    await subscribe(keys[3], { studentUserId: student });
    const oldWorkerKey = randomUUID();
    await subscribe(oldWorkerKey, { userId: tutor }, 0);
    const expectedAudience = [...baseline, first.id, second.id].sort();
    const item = await prepare("test-race");
    const results = await Promise.all([publish(item), publish(item)]);
    expect(results.map((x) => x.created).sort()).toEqual([false, true]);
    const id = "n-test-race";
    const original = await exportArticle(id);
    expect(original).toMatchObject({
      id,
      version: "test-race",
      title: draft.title,
      content: draft.content,
    });
    expect(original).not.toHaveProperty("approval");
    await subscribe(randomUUID(), { userId: tutor });
    const edited = { ...item, draft: { ...item.draft, title: "Новое название" } };
    await publish(edited);
    expect(await exportArticle(id)).toEqual(original);
    await expect(publish(edited, true)).rejects.toThrow("Адрес");
    const correction = {
      ...(await prepareMaterial({ ...edited.draft, articleId: id })),
      approval: null,
    };
    await publish(correction, true);
    expect(await exportArticle(id)).toMatchObject({
      id,
      publishedAt: original.publishedAt,
      title: edited.draft.title,
    });
    writeFileSync(resolve(dir, "archive.json"), JSON.stringify(original));
    await syncNews(dir, prisma);
    expect((await exportArticle(id)).title).toBe(edited.draft.title);
    expect(await deliveryIds(id)).toEqual(expectedAudience);
    expect(await publicationStatus("test-race")).toMatchObject({
      audience: expectedAudience.length,
    });
    const ownDeliveries = await prisma.newsDelivery.findMany({
      where: { newsId: id, userId: tutor },
    });
    expect(ownDeliveries.map(({ subscriptionId }) => subscriptionId).sort()).toEqual(
      [first.id, second.id].sort()
    );
    expect(ownDeliveries.map(({ status }) => status)).toEqual(["ACCEPTED", "ACCEPTED"]);
    expect(keys.map((key) => listTestPushes(key).length)).toEqual([1, 1, 0, 0]);
    expect(listTestPushes(oldWorkerKey)).toHaveLength(0);
    for (const key of keys.slice(0, 2)) {
      const [push] = listTestPushes(key);
      expect(push).toMatchObject({
        urgency: "low",
        payload: { ...draft.push, tag: "news-" + id, data: { type: "news", url: "/news/" + id } },
      });
      expect(Number(push.ttl)).toBeLessThanOrEqual(86400);
    }
  });

  it("rejects stale releases, missing media and updates of unknown versions before writes", async () => {
    const item = await prepare("test-invalid");
    await expect(publishNews(item, item.draft.version, item.approval.digest)).rejects.toThrow();
    await expect(publish({ ...item, url: "/news/other" })).rejects.toThrow();
    await expect(
      publish({ ...item, draft: { ...item.draft, videoFile: "missing.mp4" } })
    ).rejects.toThrow();
    await expect(publish(item, true)).rejects.toThrow();
    expect(await prisma.newsItem.count({ where: { version: item.draft.version } })).toBe(0);
  });

  it("rejects an approved first publication after a verified attachment disappears", async () => {
    const videoFile = "verified.mp4";
    copyFileSync(resolve(__dirname, "../../__tests__/fixtures/video.mp4"), resolve(dir, videoFile));
    const material = await prepareMaterial({ ...draft, version: "test-missing-media", videoFile });
    const item = {
      ...material,
      approval: {
        decision: "send" as const,
        approvedAt: new Date().toISOString(),
        digest: approvalDigest(material, "send"),
      },
    };
    expect(item.hashes[videoFile]).toMatch(/^[a-f0-9]{64}$/);
    rmSync(resolve(dir, videoFile));
    await expect(publish(item)).rejects.toThrow("Видеофайл отсутствует");
    expect(await prisma.newsItem.count({ where: { version: item.draft.version } })).toBe(0);
    expect(await prisma.newsCampaign.count({ where: { newsId: "n-" + item.draft.version } })).toBe(
      0
    );
    expect(await prisma.newsDelivery.count({ where: { newsId: "n-" + item.draft.version } })).toBe(
      0
    );
  });

  it("publishes approved current editions without a campaign on stale, missing or negative decisions, even if later approved", async () => {
    const eligible = await subscribe(keys[0], { userId: tutor });
    for (const reason of ["SKIP", "NO_DECISION", "STALE"]) {
      const item = await prepare("test-" + reason);
      const approval =
        reason === "NO_DECISION"
          ? null
          : reason === "SKIP"
            ? { ...item.approval, decision: "skip" as const, digest: approvalDigest(item, "skip") }
            : item.approval;
      await publish({
        ...item,
        approval,
        draft: { ...item.draft, content: reason === "STALE" ? "Изменение" : item.draft.content },
      });
      await publish(item);
      expect(await publicationStatus(item.draft.version)).toMatchObject({
        pushSkipReason: reason,
        audience: 0,
      });
      const newsId = "n-" + item.draft.version;
      expect(await prisma.newsCampaign.count({ where: { newsId } })).toBe(0);
      expect(await prisma.newsDelivery.count({ where: { newsId } })).toBe(0);
      expect(listTestPushes(keys[0])).toHaveLength(0);
    }
    await prisma.pushSubscription.delete({ where: { id: eligible.id } });
    const remaining = await audienceIds();
    const empty = await prepare("test-no-owned-devices");
    const publication = await publish(empty);
    expect(await deliveryIds(publication.id)).toEqual(remaining);
    expect(await publicationStatus(empty.draft.version)).toMatchObject({
      pushSkipReason: null,
      audience: remaining.length,
    });
  });

  it("exports ordered attachments and restores their exact ID and publication date without a queue", async () => {
    copyFileSync(
      resolve(__dirname, "../../__tests__/fixtures/other.png"),
      resolve(dir, "demo.png")
    );
    const material = await prepareMaterial({
      ...draft,
      version: "test-gallery",
      illustrations: [{ file: "demo.png", alt: "Пример", caption: "Урок", afterBlock: 1 }],
    });
    const item = {
      ...material,
      approval: {
        decision: "send" as const,
        approvedAt: new Date().toISOString(),
        digest: approvalDigest(material, "send"),
      },
    };
    const { id } = await publish(item);
    const archive = await exportArticle(id);
    expect(archive.illustrations).toEqual(material.draft.illustrations);
    expect(await prisma.newsCampaign.count({ where: { newsId: id } })).toBe(1);
    rmSync(resolve(dir, "demo.png"));
    expect(await publish(item)).toMatchObject({ id, created: false, updated: false });
    await prisma.newsItem.delete({ where: { id } });
    writeFileSync(resolve(dir, "published.json"), JSON.stringify(archive));
    await syncNews(dir, prisma);
    expect(await exportArticle(id)).toEqual(archive);
    expect(await prisma.newsCampaign.count({ where: { newsId: id } })).toBe(0);
  });

  it("includes a public HTTPS device in the same audience query without sending it outside the test transport", async () => {
    const device = await prisma.pushSubscription.create({
      data: {
        userId: tutor,
        endpoint: "https://push.example.com/test-only-" + randomUUID(),
        p256dh: "public",
        auth: "test",
        newsProtocol: 1,
        bindingEpoch: new Date(),
      },
    });
    const expectedAudience = await audienceIds();
    const item = await prepare("test-public-audience");
    const { id } = await publish(item);
    expect(
      await prisma.newsDelivery.findFirstOrThrow({
        where: { newsId: id, subscriptionId: device.id },
      })
    ).toMatchObject({
      status: "NO_CHANNEL",
      reason: "TEST_SINK_ONLY",
    });
    expect(await deliveryIds(id)).toEqual(expectedAudience);
    expect(await publicationStatus(item.draft.version)).toMatchObject({
      audience: expectedAudience.length,
    });
  });

  it("reports a permitted campaign with an empty audience without claiming a delivery", async () => {
    const article = await prisma.newsItem.create({
      data: {
        id: "n-test-zero-status",
        version: "test-zero-status",
        title: "Тест",
        content: "Текст",
        publishedAt: new Date(),
        campaign: {
          create: {
            title: "Тест",
            body: "Текст",
            url: "/news/n-test-zero-status",
            digest: "digest",
            expiresAt: new Date(),
          },
        },
      },
    });
    expect(await publicationStatus(article.version!)).toMatchObject({
      audience: 0,
      pushSkipReason: null,
      counts: { ACCEPTED: 0, UNKNOWN: 0, FAILED: 0 },
    });
  });

  it("preserves and validates the real address when correcting a migrated historical article", async () => {
    const article = await prisma.newsItem.create({
      data: {
        title: "Старая",
        content: "Содержание",
        version: "test-legacy-update",
        publishedAt: new Date("2024-01-01"),
        id: "legacy-update-id",
      },
    });
    const wrong = await prepare(article.version!);
    await expect(publish(wrong, true)).rejects.toThrow("Адрес");
    const material = await prepareMaterial({
      ...draft,
      version: article.version,
      articleId: article.id,
    });
    const correction = { ...material, approval: null };
    expect(correction.url).toBe("/news/" + article.id);
    expect(await publish(correction, true)).toMatchObject({ id: article.id, updated: true });
    expect(await publicationStatus(article.version!)).toMatchObject({
      url: correction.url,
      publishedAt: article.publishedAt,
    });
    expect(await prisma.newsCampaign.count({ where: { newsId: article.id } })).toBe(0);
  });

  it("rolls back article and job when the database rejects the audience snapshot", async () => {
    const item = await prepare("test-rollback");
    await subscribe(keys[0], { userId: tutor });
    await prisma.$executeRaw`ALTER TABLE news_deliveries ADD CONSTRAINT news_test_rollback CHECK ("newsId" <> 'n-test-rollback')`;
    try {
      await expect(publish(item)).rejects.toThrow();
      expect(
        await prisma.newsItem.findUnique({ where: { version: item.draft.version } })
      ).toBeNull();
      expect(await prisma.newsCampaign.count({ where: { newsId: "n-test-rollback" } })).toBe(0);
      expect(listTestPushes(keys[0])).toHaveLength(0);
    } finally {
      await prisma.$executeRaw`ALTER TABLE news_deliveries DROP CONSTRAINT news_test_rollback`;
    }
    await publish(item);
    expect(listTestPushes(keys[0])).toHaveLength(1);
  });

  it("reads every original archive entry after two imports and attaches MP4 without delivery", async () => {
    const sourceArchive = resolve(__dirname, "../../../prisma/news");
    const archive = resolve(dir, "legacy");
    mkdirSync(archive);
    for (const file of LEGACY_NEWS_FILES)
      copyFileSync(resolve(sourceArchive, file), resolve(archive, file));
    for (let i = 0; i < 2; i++) await syncNews(archive, prisma);
    const files = readdirSync(archive).filter((file) => file.endsWith(".json"));
    expect(files).toHaveLength(LEGACY_NEWS_FILES.length);
    expect((await listNews(tutor, 1, 12)).pagination.total).toBe(files.length);
    for (const file of files) {
      const input = JSON.parse(readFileSync(resolve(archive, file), "utf8"));
      const item = await prisma.newsItem.findUniqueOrThrow({ where: { version: input.version } });
      expect(await findArticle(tutor, item.id)).toMatchObject({
        ...input,
        unread: true,
        summary: expect.any(String),
      });
      expect(item.pushSkipReason).toBe("ARCHIVE");
    }
    const input = JSON.parse(readFileSync(resolve(archive, files[0]), "utf8"));
    copyFileSync(
      resolve(__dirname, "../../__tests__/fixtures/video.mp4"),
      resolve(dir, "demo.mp4")
    );
    writeFileSync(resolve(dir, "edit.json"), JSON.stringify({ ...input, videoFile: "demo.mp4" }));
    await syncNews(dir, prisma);
    expect(
      (await prisma.newsItem.findUniqueOrThrow({ where: { version: input.version } })).videoFile
    ).toBeNull();
    const { digest } = await inspectNewsMedia("demo.mp4");
    await expect(attachNewsVideo(input.version, "demo.mp4", "stale")).rejects.toThrow("изменился");
    const id = await attachNewsVideo(input.version, "demo.mp4", digest);
    await syncNews(archive, prisma);
    expect(await prisma.newsItem.findUnique({ where: { version: input.version } })).toMatchObject({
      id,
      videoFile: "demo.mp4",
    });
    await prisma.newsItem.update({ where: { id }, data: { videoFile: null } });
    await syncNews(dir, prisma);
    expect((await prisma.newsItem.findUniqueOrThrow({ where: { id } })).videoFile).toBeNull();
    await attachNewsVideo(input.version, "demo.mp4", digest);
    const updatedArchive = await exportArticle(id);
    expect(updatedArchive).toMatchObject({
      id,
      videoFile: "demo.mp4",
      publishedAt: input.publishedAt,
    });
    expect(await prisma.newsCampaign.count()).toBe(0);
  });
});
