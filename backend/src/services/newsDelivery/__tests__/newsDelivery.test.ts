import { randomUUID } from "node:crypto";
import { prisma } from "../../../lib/prisma";
import {
  acquireGlobalTestLock,
  deletePushEpochsForTest,
  GLOBAL_TEST_LOCK,
  GLOBAL_TEST_LOCK_TIMEOUT_MS,
  uniqueEmail,
  useVapidEnv,
} from "../../../__tests__/helpers";
import { bindPushSubscription } from "../../pushSubscription";
import { updateReminderSettings } from "../../reminderSettings";
import { processNewsDeliveries, recoverNewsDeliveries } from "..";
import { transmitClaimedDelivery, CLAIM_TIMEOUT_MS } from "../attemptDelivery";
import { publicationStatus } from "../../newsPublication";
import * as sink from "../../../lib/testPushSink";

describe("durable news deliveries", () => {
  useVapidEnv();
  let unlock: () => Promise<void>;
  const userId = randomUUID();
  let newsId: string;
  let subscriptionId: string;
  let transmit: jest.SpyInstance;
  const row = () => prisma.newsDelivery.findFirstOrThrow({ where: { newsId } });
  const run = () => processNewsDeliveries(newsId);
  beforeAll(async () => {
    unlock = await acquireGlobalTestLock(GLOBAL_TEST_LOCK.NEWS);
    await prisma.user.create({
      data: { id: userId, email: uniqueEmail(), password: "hash", name: "Тест" },
    });
  }, GLOBAL_TEST_LOCK_TIMEOUT_MS);
  beforeEach(async () => {
    transmit = jest.spyOn(sink, "deliverToTestPushSink").mockReturnValue(true);
    newsId = randomUUID();
    subscriptionId = randomUUID();
    await prisma.reminderSettings.create({ data: { userId, newsNotificationsEnabled: true } });
    await prisma.pushSubscription.create({
      data: {
        id: subscriptionId,
        userId,
        endpoint: "http://localhost/api/__test__/push-sink/" + newsId,
        p256dh: "key",
        auth: "secret",
        newsProtocol: 1,
        bindingEpoch: new Date(),
      },
    });
    await prisma.newsItem.create({
      data: {
        id: newsId,
        version: newsId,
        title: "Тест",
        content: "Текст",
        publishedAt: new Date(),
        campaign: {
          create: {
            title: "Тест",
            body: "Описание",
            url: "/news/" + newsId,
            digest: "digest",
            expiresAt: new Date(Date.now() + 86400000),
            deliveries: {
              create: { subscriptionId, userId, bindingVersion: 0, newsConsentVersion: 0 },
            },
          },
        },
      },
    });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await prisma.newsItem.deleteMany({ where: { id: newsId } });
    await prisma.reminderSettings.deleteMany({ where: { userId } });
    await prisma.pushSubscription.deleteMany({ where: { userId } });
    await deletePushEpochsForTest(["http://localhost/api/__test__/push-sink/" + newsId]);
  });
  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
    await unlock();
  });
  it("claims a single attempt across two workers and never repeats an accepted delivery", async () => {
    await Promise.all([run(), run()]);
    await run();
    expect(transmit).toHaveBeenCalledTimes(1);
    expect(await row()).toMatchObject({ attempts: 1, status: "ACCEPTED", claimToken: null });
  });
  it("respects retry-after, backoff, total attempts and status counts", async () => {
    const start = Date.now();
    transmit.mockImplementation(() => {
      throw { statusCode: 503, headers: { "retry-after": "600" } };
    });
    for (const [index, minutes] of [10, 30, 0].entries()) {
      await run();
      const delivery = await row();
      expect(delivery.attempts).toBe(index + 1);
      expect(delivery.status).toBe(minutes ? "RETRY" : "FAILED");
      if (minutes) {
        expect(delivery.nextAttemptAt!.getTime()).toBeGreaterThanOrEqual(start + minutes * 60_000);
        expect(await publicationStatus(newsId)).toMatchObject({
          audience: 1,
          counts: { RETRY: 1 },
          nextAttemptAt: delivery.nextAttemptAt,
        });
        await run();
        expect(transmit).toHaveBeenCalledTimes(index + 1);
        await prisma.newsDelivery.updateMany({
          where: { newsId },
          data: { nextAttemptAt: new Date(0) },
        });
      }
    }
    await run();
    expect(transmit).toHaveBeenCalledTimes(3);
  });
  it("cancels a pending retry after a tutor change and return to the original owner", async () => {
    transmit.mockImplementation(() => {
      throw { statusCode: 429 };
    });
    await run();
    expect((await row()).status).toBe("RETRY");
    const other = await prisma.user.create({
      data: { email: uniqueEmail(), name: "Другой", password: "hash" },
    });
    try {
      const data = {
        subscription: {
          endpoint: "http://localhost/api/__test__/push-sink/" + newsId,
          keys: { auth: "secret", p256dh: "key" },
        },
        newsProtocol: 1 as const,
      };
      const firstEpoch = Date.now() + 1;
      expect(
        (
          await bindPushSubscription(
            { kind: "tutor", id: other.id },
            { ...data, bindingEpoch: firstEpoch }
          )
        ).outcome
      ).toBe("updated");
      expect(
        (
          await bindPushSubscription(
            { kind: "tutor", id: userId },
            { ...data, bindingEpoch: firstEpoch + 1 }
          )
        ).outcome
      ).toBe("updated");
      const current = await prisma.pushSubscription.findUniqueOrThrow({
        where: { id: subscriptionId },
      });
      expect(current).toMatchObject({
        userId,
        newsProtocol: 1,
        p256dh: "key",
        auth: "secret",
        endpoint: data.subscription.endpoint,
      });
      expect(current.bindingVersion).not.toBe((await row()).bindingVersion);
      await prisma.newsDelivery.updateMany({
        where: { newsId },
        data: { nextAttemptAt: new Date(0) },
      });
      await run();
      expect((await row()).status).toBe("CANCELLED");
      expect(transmit).toHaveBeenCalledTimes(1);
    } finally {
      await prisma.user.delete({ where: { id: other.id } });
    }
  });

  it("does not allow a recovered UNKNOWN attempt to renew a lost claim before network transmission", async () => {
    const pausedWorker = await prisma.newsDelivery.findFirstOrThrow({
      where: { newsId },
      include: { campaign: true },
    });
    const token = "expired-claim";
    await prisma.newsDelivery.updateMany({
      where: { newsId },
      data: {
        status: "IN_FLIGHT",
        claimToken: token,
        claimedAt: new Date(Date.now() - CLAIM_TIMEOUT_MS - 1),
        attempts: 1,
      },
    });
    await run();
    expect(await row()).toMatchObject({ status: "UNKNOWN", claimToken: null });
    await transmitClaimedDelivery(pausedWorker, token);
    expect((await row()).status).toBe("UNKNOWN");
    expect(transmit).not.toHaveBeenCalled();
  });

  it.each(["consent", "binding", "removed", "expired", "restore", "stuck", "channel"])(
    "does not transmit after %s",
    async (cause) => {
      if (cause === "consent") {
        await updateReminderSettings(userId, { newsNotificationsEnabled: false });
        await updateReminderSettings(userId, { newsNotificationsEnabled: true });
      }
      if (cause === "binding")
        await prisma.pushSubscription.update({
          where: { id: subscriptionId },
          data: { bindingVersion: 2 },
        });
      if (cause === "removed")
        await prisma.pushSubscription.delete({ where: { id: subscriptionId } });
      if (cause === "expired")
        await prisma.newsCampaign.update({ where: { newsId }, data: { expiresAt: new Date(0) } });
      if (cause === "restore") await recoverNewsDeliveries(newsId);
      if (cause === "stuck")
        await prisma.newsDelivery.updateMany({
          where: { newsId },
          data: { status: "IN_FLIGHT", claimToken: "old", claimedAt: new Date(0) },
        });
      if (cause === "channel") delete process.env.VAPID_SUBJECT;
      await run();
      await run();
      expect(transmit).not.toHaveBeenCalled();
      const expected =
        (
          {
            expired: "FAILED",
            restore: "UNKNOWN",
            stuck: "UNKNOWN",
            channel: "NO_CHANNEL",
          } as Record<string, string>
        )[cause] ?? "CANCELLED";
      expect((await row()).status).toBe(expected);
    }
  );
  it.each([
    [410, "GONE"],
    [400, "FAILED"],
    [408, "UNKNOWN"],
    [500, "UNKNOWN"],
  ])("never retries %s (%s)", async (statusCode, outcome) => {
    transmit.mockImplementation(() => {
      throw { statusCode };
    });
    await run();
    await run();
    expect((await row()).status).toBe(outcome);
    expect(transmit).toHaveBeenCalledTimes(1);
  });
});
