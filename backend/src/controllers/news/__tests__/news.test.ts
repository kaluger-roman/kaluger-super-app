import { readFileSync, symlinkSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import request from "supertest";
import { faker } from "@faker-js/faker";
import { syncNews } from "../../../scripts/syncNews";
import { attachNewsVideo } from "../../../services/newsPublication";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import { generateToken } from "../../../utils/auth";
import {
  uniqueEmail,
  acquireGlobalTestLock,
  GLOBAL_TEST_LOCK,
  GLOBAL_TEST_LOCK_TIMEOUT_MS,
} from "../../../__tests__/helpers";

describe("news integration tests", () => {
  let authToken: string;
  let userId: string;

  let unlock: () => Promise<void>;
  beforeAll(async () => {
    unlock = await acquireGlobalTestLock(GLOBAL_TEST_LOCK.NEWS);
    await prisma.newsItem.deleteMany();
    const user = await prisma.user.create({
      data: {
        email: uniqueEmail(),
        password: "hashed",
        name: faker.person.fullName(),
      },
    });

    userId = user.id;
    authToken = generateToken({ userId: user.id, email: user.email });
  }, GLOBAL_TEST_LOCK_TIMEOUT_MS);

  beforeEach(async () => {
    await prisma.newsReadStatus.deleteMany({ where: { userId } });
    await prisma.newsItem.deleteMany();
  });

  afterAll(async () => {
    await prisma.newsReadStatus.deleteMany({ where: { userId } });
    await prisma.newsItem.deleteMany();
    await prisma.user.delete({ where: { id: userId } });
    await unlock();
  });

  it("continues after a missing published attachment but rejects a missing replacement", async () => {
    const directory = mkdtempSync(join(tmpdir(), "news-sync-"));
    const entry = { title: "Обзор", content: "Текст", publishedAt: new Date(), version: "first" };
    const videoFile = "missing-published-demo.mp4";
    try {
      await prisma.newsItem.create({ data: { ...entry, videoFile } });
      writeFileSync(join(directory, "1.json"), JSON.stringify({ ...entry, videoFile }));
      writeFileSync(join(directory, "2.json"), JSON.stringify({ ...entry, version: "second" }));
      await syncNews(directory, prisma);
      expect(await prisma.newsItem.count({ where: { version: "second" } })).toBe(1);
      writeFileSync(
        join(directory, "1.json"),
        JSON.stringify({ ...entry, videoFile: "missing-new.mp4" })
      );
      await syncNews(directory, prisma);
      expect(
        (await prisma.newsItem.findUniqueOrThrow({ where: { version: "first" } })).videoFile
      ).toBe(videoFile);
      await expect(attachNewsVideo("first", "missing-new.mp4", "irrelevant")).rejects.toThrow(
        "Видеофайл отсутствует"
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rejects an archived ID reserved by the unread endpoint before inserting an inaccessible article", async () => {
    const directory = mkdtempSync(join(tmpdir(), "news-reserved-"));
    try {
      writeFileSync(
        join(directory, "reserved.json"),
        JSON.stringify({
          id: "HAS-UNREAD",
          title: "Тест",
          content: "Текст",
          version: "reserved-test",
          publishedAt: new Date(),
        })
      );
      await expect(syncNews(directory, prisma)).rejects.toThrow("зарезервирован");
      expect(await prisma.newsItem.count()).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  describe("GET /api/news", () => {
    it("should return empty list when no news exist", async () => {
      const res = await request(app)
        .get("/api/news")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.news).toEqual([]);
      expect(res.body.pagination).toMatchObject({
        page: 1,
        limit: 12,
        total: 0,
        totalPages: 0,
      });
    });

    it("should return news sorted by publishedAt descending", async () => {
      const older = await prisma.newsItem.create({
        data: {
          title: "Old news",
          content: "Old content",
          publishedAt: new Date("2024-01-01"),
        },
      });
      const newer = await prisma.newsItem.create({
        data: {
          title: "New news",
          content: "New content",
          publishedAt: new Date("2024-06-01"),
        },
      });

      const res = await request(app)
        .get("/api/news")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.news).toHaveLength(2);
      expect(res.body.news[0].id).toBe(newer.id);
      expect(res.body.news[1].id).toBe(older.id);
    });

    it("should use default pagination (page=1, limit=12)", async () => {
      await prisma.newsItem.create({
        data: {
          title: "News",
          content: "Content",
          publishedAt: new Date(),
        },
      });

      const res = await request(app)
        .get("/api/news")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.limit).toBe(12);
    });

    it("returns stable 12/12/3 pages, clamps outliers and derives summaries without formatting", async () => {
      const ids = Array.from({ length: 27 }, (_, i) => "tie" + String(i).padStart(2, "0"));
      const publishedAt = new Date("2020-04-04");
      await prisma.newsItem.createMany({
        data: ids.map((id, i) => ({
          id,
          title: "Новость",
          publishedAt,
          content: "**Новости**\n\n- Урок **добавлен** в календарь\nПродолжение",
          summary: i === 26 ? "Анонс" : null,
        })),
      });
      const load = async (page: string) =>
        (
          await request(app)
            .get("/api/news?page=" + page)
            .set("Authorization", "Bearer " + authToken)
            .expect(200)
        ).body;
      const pages = await Promise.all(["1", "2", "3"].map(load));
      expect(pages.map((page) => page.news.length)).toEqual([12, 12, 3]);
      expect(pages.flatMap((page) => page.news.map((item: { id: string }) => item.id))).toEqual(
        [...ids].reverse()
      );
      expect(pages[0].news[0].summary).toBe("Анонс");
      expect(pages[0].news[1].summary).toBe("Урок добавлен в календарь");
      for (const page of ["0", "-4", "2a", "2.5", "2e2", "3&page=2"])
        expect((await load(page)).pagination.page).toBe(1);
      expect((await load("9".repeat(500))).pagination.page).toBe(3);
      await prisma.newsItem.deleteMany({ where: { id: { in: ids.slice(12) } } });
      expect((await load("2")).pagination).toEqual({
        page: 1,
        limit: 12,
        total: 12,
        totalPages: 1,
      });
    });

    it("limits the legacy fallback by Unicode code points and keeps the original title and content", async () => {
      const content = "**Раздел**\n- " + "🎁".repeat(240);
      await prisma.newsItem.createMany({
        data: [content, "**Только заголовок**"].map((text, i) => ({
          title: "Заголовок",
          content: text,
          publishedAt: new Date(100 - i),
        })),
      });
      const { body } = await request(app)
        .get("/api/news")
        .set("Authorization", "Bearer " + authToken)
        .expect(200);
      expect(body.news[0].content).toBe(content);
      expect([...body.news[0].summary]).toHaveLength(220);
      expect(body.news[1].summary).toBe("Заголовок");
    });

    it("should respect page and limit query params", async () => {
      for (let i = 0; i < 5; i++) {
        await prisma.newsItem.create({
          data: {
            title: `News ${i}`,
            content: `Content ${i}`,
            publishedAt: new Date(2024, 0, i + 1),
          },
        });
      }

      const res = await request(app)
        .get("/api/news?page=2&limit=2")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.news).toHaveLength(2);
      expect(res.body.pagination).toMatchObject({
        page: 2,
        limit: 2,
        total: 5,
        totalPages: 3,
      });
    });

    it("should clamp page to min 1, limit to min 1 / max 100", async () => {
      const resMinPage = await request(app)
        .get("/api/news?page=-5")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(resMinPage.body.pagination.page).toBe(1);

      const resMaxLimit = await request(app)
        .get("/api/news?limit=999")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(resMaxLimit.body.pagination.limit).toBe(100);
    });

    it("derives a readable summary from the original historical markup", async () => {
      const legacy = JSON.parse(
        readFileSync(join(__dirname, "../../../../prisma/news/2026-02-24.json"), "utf8")
      );
      await prisma.newsItem.create({
        data: {
          title: legacy.title,
          content: legacy.content,
          publishedAt: new Date(legacy.publishedAt),
        },
      });
      const response = await request(app)
        .get("/api/news")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);
      expect(response.body.news[0].summary).toContain("teacher.kaluger.ru");
      expect(response.body.news[0].summary).not.toContain("`");
      expect(response.body.news[0].content).toBe(legacy.content);
    });

    it("should return correct response format", async () => {
      await prisma.newsItem.create({
        data: {
          title: "Test Title",
          content: "Test Content",
          version: "1.0.0",
          publishedAt: new Date("2024-06-15T12:00:00Z"),
        },
      });

      const res = await request(app)
        .get("/api/news")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      const item = res.body.news[0];
      expect(item).toHaveProperty("id");
      expect(item.title).toBe("Test Title");
      expect(item.content).toBe("Test Content");
      expect(item.version).toBe("1.0.0");
      expect(item.videoFile).toBeNull();
      expect(item.publishedAt).toBe("2024-06-15T12:00:00.000Z");
      expect(item.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it("should return 401 without auth token", async () => {
      await request(app).get("/api/news").expect(401);
    });
  });

  describe("GET /api/news/videos/:file", () => {
    const originalDirectory = process.env.NEWS_VIDEO_DIR;
    let directory: string;
    const videoBytes = readFileSync(join(__dirname, "../../../__tests__/fixtures/video.mp4"));
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAGUlEQVR4nGNkYPjPQApgIUn1qIZRDUNKAwBsIAE94xryDgAAAABJRU5ErkJggg==",
      "base64"
    );

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), "news-video-"));
      process.env.NEWS_VIDEO_DIR = directory;
      writeFileSync(join(directory, "lesson-demo.mp4"), videoBytes);
      writeFileSync(join(directory, "draft-demo.mp4"), videoBytes);
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
      if (originalDirectory === undefined) delete process.env.NEWS_VIDEO_DIR;
      else process.env.NEWS_VIDEO_DIR = originalDirectory;
    });

    it("should expose the video filename in the news and serve byte ranges for playback", async () => {
      await prisma.newsItem.create({
        data: {
          title: "News with video",
          content: "Content",
          publishedAt: new Date(),
          videoFile: "lesson-demo.mp4",
        },
      });
      const news = await request(app)
        .get("/api/news")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);
      expect(news.body.news[0].videoFile).toBe("lesson-demo.mp4");

      const video = await request(app)
        .get("/api/news/videos/lesson-demo.mp4")
        .set("Range", "bytes=0-4")
        .expect(206);
      expect(video.headers["content-type"]).toMatch(/video\/mp4/);
      expect(video.headers["cache-control"]).toBe("no-store");
      expect(video.headers["content-range"]).toBe("bytes 0-4/" + videoBytes.length);
      expect(video.headers["content-length"]).toBe("5");
      expect(video.body).toEqual(videoBytes.subarray(0, 5));
    });

    it("does not cache published media and rejects its address after the last relation is removed", async () => {
      writeFileSync(join(directory, "detached.png"), png);
      const article = await prisma.newsItem.create({
        data: {
          title: "Тест",
          content: "Текст",
          publishedAt: new Date(),
          images: { create: [{ position: 0, file: "detached.png", alt: "Обложка" }] },
        },
      });
      await request(app)
        .get("/api/news/images/detached.png")
        .expect(200)
        .expect("Cache-Control", "no-store");
      await prisma.newsImage.deleteMany({ where: { newsId: article.id } });
      await request(app).get("/api/news/images/detached.png").expect(404);
    });

    it("returns a 416 for ranges past the end of the video", async () => {
      await prisma.newsItem.create({
        data: {
          title: "Тест",
          content: "Текст",
          publishedAt: new Date(),
          videoFile: "lesson-demo.mp4",
        },
      });
      await request(app)
        .get("/api/news/videos/lesson-demo.mp4")
        .set("Range", "bytes=999999-")
        .expect(416)
        .expect("Content-Range", "bytes */" + videoBytes.length);
    });

    it("returns an authenticated article with images in order, and serves only its valid attachments", async () => {
      const cover = { file: "cover.png", alt: "Обложка" };
      const illustration = { file: "inner.png", alt: "Пример", caption: "Шаг", afterBlock: 1 };
      const { id } = await prisma.newsItem.create({
        data: {
          title: "Новость",
          content: "Строка",
          publishedAt: new Date(),
          videoFile: "corrupt.mp4",
          images: {
            create: [
              { ...illustration, position: 1 },
              { ...cover, position: 0 },
            ],
          },
        },
      });
      const article = "/api/news/" + id;
      await request(app).get(article).expect(401);
      await request(app)
        .get("/api/news/missing")
        .set("Authorization", "Bearer " + authToken)
        .expect(404);
      const get = async () =>
        (
          await request(app)
            .get(article)
            .set("Authorization", "Bearer " + authToken)
            .expect(200)
        ).body;
      expect(await get()).toMatchObject({
        id,
        cover,
        illustrations: [illustration],
        unread: true,
        videoFile: "corrupt.mp4",
      });
      writeFileSync(join(directory, cover.file), png);
      writeFileSync(join(directory, "other.png"), png);
      writeFileSync(join(directory, "corrupt.mp4"), png);
      const response = await request(app)
        .get("/api/news/images/cover.png")
        .expect(200)
        .expect("Content-Type", /image\/png/);
      expect(response.body).toEqual(png);
      await request(app).get("/api/news/images/inner.png").expect(404);
      symlinkSync(join(directory, cover.file), join(directory, illustration.file));
      for (const path of [
        "images/inner.png",
        "images/other.png",
        "images/%2e%2e%2fother.png",
        "videos/corrupt.mp4",
        "images/lesson-demo.mp4",
        "videos/cover.png",
      ]) {
        await request(app)
          .get("/api/news/" + path)
          .expect(404);
      }
      writeFileSync(join(directory, cover.file), videoBytes);
      await request(app).get("/api/news/images/cover.png").expect(404);
      expect((await get()).unread).toBe(true);
    });

    it.each([
      ["article.jpg", "image/jpeg"],
      ["article.webp", "image/webp"],
    ])("serves a valid %s cover as %s", async (file, mime) => {
      const bytes = readFileSync(join(__dirname, "../../../__tests__/fixtures", file));
      writeFileSync(join(directory, file), bytes);
      await prisma.newsItem.create({
        data: {
          title: "Статья",
          content: "Текст",
          publishedAt: new Date(),
          images: { create: { position: 0, file, alt: "Обложка" } },
        },
      });
      const response = await request(app)
        .get("/api/news/images/" + file)
        .expect(200)
        .expect("Content-Type", mime);
      expect(response.body).toEqual(bytes);
      writeFileSync(join(directory, file), bytes.subarray(0, bytes.length - 5));
      await request(app)
        .get("/api/news/images/" + file)
        .expect(404);
    });
    it("should hide unattached and invalid files", async () => {
      await request(app).get("/api/news/videos/draft-demo.mp4").expect(404);
      await request(app).get("/api/news/videos/missing.mp4").expect(404);
      await request(app).get("/api/news/videos/%2e%2e%2fother.mp4").expect(404);
    });
  });

  describe("GET /api/news/has-unread", () => {
    it("should return false when no news exist", async () => {
      const res = await request(app)
        .get("/api/news/has-unread")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.hasUnread).toBe(false);
    });

    it("should return true when news exist but no read status", async () => {
      await prisma.newsItem.create({
        data: {
          title: "Unread",
          content: "Content",
          publishedAt: new Date(),
        },
      });

      const res = await request(app)
        .get("/api/news/has-unread")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.hasUnread).toBe(true);
    });

    it("should return true when lastReadAt < latest publishedAt", async () => {
      await prisma.newsItem.create({
        data: {
          title: "New",
          content: "Content",
          publishedAt: new Date("2024-06-15"),
        },
      });

      await prisma.newsReadStatus.create({
        data: {
          userId,
          lastReadAt: new Date("2024-06-01"),
        },
      });

      const res = await request(app)
        .get("/api/news/has-unread")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.hasUnread).toBe(true);
    });

    it("should return false when lastReadAt >= latest publishedAt", async () => {
      await prisma.newsItem.create({
        data: {
          title: "Old",
          content: "Content",
          publishedAt: new Date("2024-06-01"),
        },
      });

      await prisma.newsReadStatus.create({
        data: {
          userId,
          lastReadAt: new Date("2024-06-15"),
        },
      });

      const res = await request(app)
        .get("/api/news/has-unread")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.hasUnread).toBe(false);
    });
  });

  describe("POST /api/news/mark-read", () => {
    const getFeed = async (token = authToken) =>
      (
        await request(app)
          .get("/api/news")
          .set("Authorization", "Bearer " + token)
          .expect(200)
      ).body;
    const markAll = () =>
      request(app)
        .post("/api/news/mark-read")
        .set("Authorization", "Bearer " + authToken)
        .send({ all: true })
        .expect(200);
    const item = { title: "Новость", content: "Текст", publishedAt: new Date("2024-01-02") };

    it("requires explicit all=true and records IDs instead of creating a legacy boundary", async () => {
      await prisma.newsItem.createMany({ data: Array.from({ length: 13 }, () => item) });
      for (const body of [{}, { all: false }, { all: "true" }])
        await request(app)
          .post("/api/news/mark-read")
          .set("Authorization", "Bearer " + authToken)
          .send(body)
          .expect(400);
      expect((await getFeed()).unreadCount).toBe(13);
      await markAll();
      await markAll();
      expect(await prisma.newsReadStatus.findUnique({ where: { userId } })).toBeNull();
      expect(await prisma.newsRead.count({ where: { userId } })).toBe(13);
      expect((await getFeed()).unreadCount).toBe(0);
    });

    it("preserves the inclusive legacy boundary and reads only one article for the current tutor", async () => {
      const lastReadAt = new Date("2024-01-01");
      await prisma.newsReadStatus.create({ data: { userId, lastReadAt } });
      await prisma.newsItem.create({ data: { ...item, publishedAt: lastReadAt } });
      const first = await prisma.newsItem.create({ data: item });
      await prisma.newsItem.create({ data: item });
      expect((await getFeed()).unreadCount).toBe(2);
      const read = (id: string) =>
        request(app)
          .post("/api/news/" + id + "/read")
          .set("Authorization", "Bearer " + authToken);
      await read("missing").expect(404);
      await Promise.all([read(first.id).expect(200), read(first.id).expect(200)]);
      expect((await getFeed()).unreadCount).toBe(1);
      expect(
        (
          await request(app)
            .get("/api/news/" + first.id)
            .set("Authorization", "Bearer " + authToken)
            .expect(200)
        ).body.unread
      ).toBe(false);
      const other = await prisma.user.create({
        data: { email: uniqueEmail(), password: "hash", name: "Тест" },
      });
      try {
        expect(
          (await getFeed(generateToken({ userId: other.id, email: other.email }))).unreadCount
        ).toBe(3);
      } finally {
        await prisma.user.delete({ where: { id: other.id } });
      }
      await markAll();
      expect(
        (await prisma.newsReadStatus.findUniqueOrThrow({ where: { userId } })).lastReadAt
      ).toEqual(lastReadAt);
      expect((await getFeed()).unreadCount).toBe(0);
    });

    it("does not mark concurrent uncommitted publications even at the same timestamp", async () => {
      await prisma.newsItem.create({ data: item });
      const later = await prisma.$transaction(async (tx) => {
        const pending = await tx.newsItem.create({ data: item });
        await markAll();
        return pending;
      });
      const feed = await getFeed();
      expect(feed.unreadCount).toBe(1);
      expect(feed.news.filter((entry: { unread: boolean }) => entry.unread)).toMatchObject([
        { id: later.id },
      ]);
    });

    it("should return Russian success message", async () => {
      const res = await request(app)
        .post("/api/news/mark-read")
        .send({ all: true })
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.message).toBe("Новости отмечены как прочитанные");
    });
  });

  describe("cross-endpoint", () => {
    it("should return hasUnread false after mark-read", async () => {
      await prisma.newsItem.create({
        data: {
          title: "News",
          content: "Content",
          publishedAt: new Date(),
        },
      });

      const beforeRes = await request(app)
        .get("/api/news/has-unread")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(beforeRes.body.hasUnread).toBe(true);

      await request(app)
        .post("/api/news/mark-read")
        .send({ all: true })
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      const afterRes = await request(app)
        .get("/api/news/has-unread")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(afterRes.body.hasUnread).toBe(false);
    });
  });
});
