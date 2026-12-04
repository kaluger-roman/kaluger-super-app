import { Prisma } from "@prisma/client";
import type { PushSubscription } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { PushSubscriptionDto } from "../../types";
import {
  MAX_PUSH_SUBSCRIPTION_BIND_ATTEMPTS,
  MAX_PUSH_SUBSCRIPTIONS_PER_OWNER,
} from "./pushSubscription.constants";
import {
  holdsSubscription,
  isOwnedBy,
  toOwnerFields,
  toOwnerFilter,
} from "./pushSubscription.helpers";
import type { BindPushSubscriptionResult, PushSubscriptionOwner } from "./pushSubscription.types";

const dropSurplusSubscriptions = async (
  owner: PushSubscriptionOwner,
  keptId: string
): Promise<void> => {
  const surplus = await prisma.pushSubscription.findMany({
    where: { ...toOwnerFilter(owner), id: { not: keptId } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: MAX_PUSH_SUBSCRIPTIONS_PER_OWNER - 1,
    select: { id: true },
  });
  if (surplus.length === 0) return;
  await prisma.pushSubscription.deleteMany({ where: { id: { in: surplus.map(({ id }) => id) } } });
};

// The browser's holder takes over a subscription left by another account (contracts/push-api.md).
// Beyond MAX_PUSH_SUBSCRIPTIONS_PER_OWNER the owner's devices registered longest ago are dropped.
export const bindPushSubscription = async (
  owner: PushSubscriptionOwner,
  { subscription, deviceName }: PushSubscriptionDto
): Promise<BindPushSubscriptionResult> => {
  const { endpoint, keys } = subscription;
  const data = {
    channel: "WEB_PUSH" as const,
    p256dh: keys.p256dh,
    auth: keys.auth,
    deviceName: deviceName || null,
    ...toOwnerFields(owner),
  };

  for (let attempt = 1; ; attempt += 1) {
    const existing = await prisma.pushSubscription.findUnique({ where: { endpoint } });
    if (existing && !isOwnedBy(existing, owner) && !holdsSubscription(existing, keys)) {
      return { outcome: "forbidden" };
    }

    let bound: PushSubscription;
    try {
      bound = existing
        ? await prisma.pushSubscription.update({
            // The owner and keys checked above must still match when the update runs.
            where: {
              id: existing.id,
              userId: existing.userId,
              studentUserId: existing.studentUserId,
              p256dh: existing.p256dh,
              auth: existing.auth,
            },
            data: { ...data, createdAt: new Date() },
          })
        : await prisma.pushSubscription.create({ data: { ...data, endpoint } });
    } catch (error) {
      if (
        attempt >= MAX_PUSH_SUBSCRIPTION_BIND_ATTEMPTS ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== (existing ? "P2025" : "P2002")
      ) {
        throw error;
      }
      continue;
    }

    await dropSurplusSubscriptions(owner, bound.id);
    return { outcome: existing ? "updated" : "created", subscription: bound };
  }
};
