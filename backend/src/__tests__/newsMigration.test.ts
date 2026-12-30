import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { PUSH_BINDING_EPOCH_WINDOW_MS } from "../lib/pushBindingEpoch";

const migrationDir = resolve(__dirname, "../../prisma/migrations");
const migration = "20261230090000_news_feed";
const schema = "news_migration_" + randomUUID().replaceAll("-", "");
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set("schema", schema);
const source = new PrismaClient({ datasourceUrl: url.href });
const sql = (name: string) =>
  readFileSync(resolve(migrationDir, name, "migration.sql"), "utf8").replaceAll(
    '"public".',
    '"' + schema + '".'
  );
const execute = (input: string) =>
  execFileSync(
    process.execPath,
    [
      require.resolve("prisma/build/index.js"),
      "db",
      "execute",
      "--stdin",
      "--schema",
      "prisma/schema.prisma",
    ],
    {
      env: { ...process.env, DATABASE_URL: url.href },
      stdio: "pipe",
      input: 'SET search_path TO "' + schema + '";\n' + input,
    }
  );
jest.setTimeout(60_000);

describe("news feed migration", () => {
  afterAll(async () => {
    await source.$disconnect();
    await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
  });

  it("rejects duplicate versions before DDL and preserves the archive, boundaries and active tutor devices", async () => {
    await prisma.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    execute(
      readdirSync(migrationDir)
        .filter((name) => name < migration && /^\d/.test(name))
        .sort()
        .map((name) => "BEGIN;\n" + sql(name) + "\nCOMMIT;")
        .join("\n") +
        `
      INSERT INTO users (id,email,password,name,"updatedAt") SELECT x,x,'hash',x,now() FROM unnest(ARRAY['a','b','c']) x;
      INSERT INTO student_users (id,email,password,name,"updatedAt") VALUES ('s','s','hash','s',now());
      INSERT INTO reminder_settings (id,"userId","updatedAt",enabled,intervals,"callNotificationsEnabled")
      VALUES ('a','a',now(),true,ARRAY[15],false),('c','c',now(),true,ARRAY[10],true);
      INSERT INTO push_subscriptions(id,endpoint,p256dh,auth,"userId","studentUserId")
      VALUES ('a','a','key','auth','a',null),('b','b','key','auth','b',null),('b2','b2','key','auth','b',null),('s','s','key','auth',null,'s');
      INSERT INTO news_read_statuses(id,"userId","lastReadAt") VALUES ('a','a','2020-01-02'),('b','b','2020-01-01');
      INSERT INTO news_items(id,title,content,"videoFile",version,"publishedAt","updatedAt") VALUES
      ('1','A','a','demo.mp4','collision','2020-01-02',now()),('2','B','b',NULL,'collision','2020-01-02',now()),
      ('3','C','c',NULL,NULL,'2020-01-01',now()),('4','D','d',NULL,NULL,'2020-01-03',now());
    `
    );
    expect(() => execute(sql(migration))).toThrow(/collision/);
    expect(
      await source.$queryRaw`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='news_items' AND column_name='summary'`
    ).toEqual([{ n: 0 }]);
    await source.$executeRaw`UPDATE news_items SET version='other' WHERE id='2'`;
    const archive = () =>
      source.newsItem.findMany({
        select: {
          id: true,
          title: true,
          content: true,
          version: true,
          videoFile: true,
          publishedAt: true,
        },
        orderBy: { id: "asc" },
      });
    const before = await archive();
    const history = await source.newsReadStatus.findMany({ orderBy: { id: "asc" } });
    execute(sql(migration));
    execute(sql("20261230110000_news_push_protocol"));
    execute(sql("20261230120000_push_binding_epoch"));
    execute(sql("20261230130000_push_endpoint_identity"));
    execute(sql("20261230140000_push_epoch_retention"));
    expect(await archive()).toEqual(before);
    expect(await source.newsReadStatus.findMany({ orderBy: { id: "asc" } })).toEqual(history);
    expect(await source.newsCampaign.count()).toBe(0);
    expect(await source.newsDelivery.count()).toBe(0);
    expect(await source.reminderSettings.findMany({ orderBy: { userId: "asc" } })).toMatchObject([
      {
        userId: "a",
        enabled: true,
        intervals: [15],
        callNotificationsEnabled: false,
        newsNotificationsEnabled: true,
      },
      {
        userId: "b",
        enabled: false,
        intervals: [],
        callNotificationsEnabled: true,
        newsNotificationsEnabled: true,
      },
      {
        userId: "c",
        enabled: true,
        intervals: [10],
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      },
    ]);
    expect(
      await source.pushSubscription.count({
        where: { bindingVersion: 0, newsProtocol: 0, bindingEpoch: null },
      })
    ).toBe(4);
    await expect(
      source.pushSubscription.update({ where: { id: "s" }, data: { userId: "a" } })
    ).rejects.toThrow(/single_owner/);

    // All restored devices in this private schema still have protocol 0. Exercise the
    // real publication transaction with a genuinely empty eligible audience.
    const previousUrl = process.env.DATABASE_URL;
    try {
      process.env.DATABASE_URL = url.href;
      await jest.isolateModulesAsync(async () => {
        const { prisma: isolated } = await import("../lib/prisma");
        try {
          const { prepareMaterial, approvalDigest, publicationDigest } =
            await import("../services/newsEditorial");
          const { publishNews, publicationStatus } = await import("../services/newsPublication");
          const { prunePushEndpointEpochs } = await import("../services/pushSubscription");
          const material = await prepareMaterial({
            version: "empty-audience",
            releaseDate: "2026-12-30",
            title: "Тестовое обновление",
            summary: "Анонс",
            content: "Текст",
            push: { title: "Обновление", body: "Текст уведомления" },
          });
          const item = {
            ...material,
            approval: {
              decision: "send" as const,
              approvedAt: new Date().toISOString(),
              digest: approvalDigest(material, "send"),
            },
          };
          const result = await publishNews(item, item.draft.version, publicationDigest(item));
          expect(await publicationStatus(item.draft.version)).toMatchObject({
            audience: 0,
            pushSkipReason: null,
          });
          expect(await isolated.newsDelivery.count({ where: { newsId: result.id } })).toBe(0);
          expect(await source.newsCampaign.count({ where: { newsId: result.id } })).toBe(1);

          const now = Date.now();
          const old = new Date(now - PUSH_BINDING_EPOCH_WINDOW_MS - 1000);
          const recent = new Date(now);
          const identities = [randomUUID(), randomUUID(), randomUUID()];
          await isolated.pushEndpointEpoch.createMany({
            data: [
              { identity: identities[0], epoch: old, recordedAt: old },
              { identity: identities[1], epoch: recent, recordedAt: old },
              { identity: identities[2], epoch: old, recordedAt: recent },
            ],
          });
          await prunePushEndpointEpochs(now);
          expect(
            await source.pushEndpointEpoch.findMany({
              where: { identity: { in: identities } },
              select: { identity: true },
              orderBy: { identity: "asc" },
            })
          ).toEqual(
            identities
              .slice(1)
              .sort()
              .map((identity) => ({ identity }))
          );
        } finally {
          await isolated.$disconnect();
        }
      });
    } finally {
      if (previousUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousUrl;
    }
  });
});
