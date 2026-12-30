import { randomUUID } from "node:crypto";
import type { NewsDelivery, NewsCampaign, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { sendWebPushDetailed } from "../../lib/webPush";
import type { WebPushResult } from "../../types";

export const CLAIM_TIMEOUT_MS = 600_000;

export const ambiguous = (reason: string) => ({
  status: "UNKNOWN" as const,
  reason,
  claimToken: null,
  claimedAt: null,
  nextAttemptAt: null,
});

export const recoverNewsDeliveries = (newsId?: string) =>
  prisma.newsDelivery.updateMany({
    where: { newsId, status: { in: ["IN_FLIGHT", "PENDING", "RETRY"] } },
    data: ambiguous("RESTORED_SNAPSHOT"),
  });

const resolveAttempt = (outcome: WebPushResult, attempt: number, expiresAt: Date) => {
  if (outcome.status !== "RETRY")
    return { ...outcome, reason: outcome.status === "ACCEPTED" ? null : outcome.reason };
  if (attempt >= 3) return { status: "FAILED" as const, reason: "ATTEMPTS_EXHAUSTED" };
  const delay = (attempt === 1 ? 5 : 30) * 60_000;
  const nextAttemptAt = new Date(Math.max(Date.now() + delay, outcome.retryAt?.getTime() ?? 0));
  return nextAttemptAt >= expiresAt
    ? { status: "FAILED" as const, reason: "EXPIRED" }
    : { status: "RETRY" as const, reason: outcome.reason, nextAttemptAt };
};

export const ready = (now: Date): Prisma.NewsDeliveryWhereInput => ({
  status: { in: ["PENDING", "RETRY"] },
  attempts: { lt: 3 },
  OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
  campaign: { expiresAt: { gt: now } },
});

export const renewClaim = async (
  newsId: string,
  subscriptionId: string,
  claimToken: string,
  now: Date
) => {
  const { count } = await prisma.newsDelivery.updateMany({
    where: {
      newsId,
      subscriptionId,
      status: "IN_FLIGHT",
      claimToken,
      claimedAt: { gte: new Date(now.getTime() - CLAIM_TIMEOUT_MS) },
    },
    data: { claimedAt: now },
  });
  return count === 1;
};

export const attemptDelivery = async (row: NewsDelivery & { campaign: NewsCampaign }) => {
  const { newsId, subscriptionId } = row;
  const claimToken = randomUUID();
  const claimedAt = new Date();
  const key = { newsId, subscriptionId };
  const claim = await prisma.newsDelivery.updateMany({
    where: { ...ready(claimedAt), ...key, attempts: row.attempts },
    data: {
      status: "IN_FLIGHT",
      claimToken,
      claimedAt,
      attempts: { increment: 1 },
      nextAttemptAt: null,
      reason: null,
    },
  });
  if (!claim.count) return;
  await transmitClaimedDelivery(row, claimToken);
};

// Claim execution is also used after a worker resumes. It must own the live claim before IO.
export const transmitClaimedDelivery = async (
  row: NewsDelivery & { campaign: NewsCampaign },
  claimToken: string
) => {
  const { newsId, subscriptionId, userId, bindingVersion, newsConsentVersion, campaign } = row;
  const key = { newsId, subscriptionId };
  const renewedAt = new Date();
  if (!(await renewClaim(newsId, subscriptionId, claimToken, renewedAt))) return;
  const device = await prisma.pushSubscription.findFirst({
    where: {
      id: subscriptionId,
      userId,
      studentUserId: null,
      bindingVersion,
      channel: "WEB_PUSH",
      newsProtocol: 1,
      bindingEpoch: { not: null },
      user: { reminderSettings: { newsNotificationsEnabled: true, newsConsentVersion } },
    },
  });
  if (Date.now() - renewedAt.getTime() >= CLAIM_TIMEOUT_MS) return;
  const { title, body, url, expiresAt } = campaign;
  const ttl = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  const result = !device
    ? { status: "CANCELLED" as const, reason: "NO_LONGER_ELIGIBLE" }
    : ttl < 1
      ? { status: "FAILED" as const, reason: "EXPIRED" }
      : resolveAttempt(
          await sendWebPushDetailed(
            device,
            { title, body, tag: "news-" + newsId, data: { type: "news", url } },
            { TTL: Math.min(86400, ttl), urgency: "low" }
          ),
          row.attempts + 1,
          expiresAt
        );
  await prisma.newsDelivery.updateMany({
    where: { ...key, status: "IN_FLIGHT", claimToken },
    data: { ...result, claimToken: null, claimedAt: null },
  });
};
