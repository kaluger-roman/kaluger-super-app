import { Prisma } from "@prisma/client";
import type { PushSubscription } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { isCurrentPushBindingEpoch } from "../../lib/pushBindingEpoch";
import { normalizePushEndpoint } from "../../lib/webPushEndpoint";
import type { PushSubscriptionDto } from "../../types";
import {
  endpointBindingFilter,
  ensureEndpointIdentities,
  legacyAliases,
  lockEndpoint,
  pushEndpointIdentity,
  pushCredentialIdentity,
  recordEndpointEpoch,
} from "./endpointIdentity";
import {
  MAX_PUSH_SUBSCRIPTION_BIND_ATTEMPTS,
  MAX_PUSH_SUBSCRIPTIONS_PER_OWNER,
} from "./pushSubscription.constants";
import {
  holdsSubscription,
  isOwnedBy,
  sameRetryBinding,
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
    select: { id: true, bindingVersion: true, createdAt: true },
  });
  if (surplus.length === 0) return;
  await prisma.pushSubscription.deleteMany({ where: { ...toOwnerFilter(owner), OR: surplus } });
};

// The browser's holder takes over a subscription left by another account (contracts/push-api.md).
// Beyond MAX_PUSH_SUBSCRIPTIONS_PER_OWNER the owner's devices registered longest ago are dropped.
export const bindPushSubscription = async (
  owner: PushSubscriptionOwner,
  { subscription, deviceName, newsProtocol, bindingEpoch }: PushSubscriptionDto
): Promise<BindPushSubscriptionResult> => {
  const { keys } = subscription;
  const endpoint = normalizePushEndpoint(subscription.endpoint);
  if (!endpoint) return { outcome: "forbidden" };
  if (bindingEpoch !== undefined && !isCurrentPushBindingEpoch(bindingEpoch))
    return { outcome: "conflict" };
  const requestedEpoch = bindingEpoch === undefined ? null : new Date(bindingEpoch);
  const identity = pushEndpointIdentity(endpoint);
  const credentialIdentity = pushCredentialIdentity(endpoint, keys);
  const data = {
    endpointIdentity: identity,
    channel: "WEB_PUSH" as const,
    p256dh: keys.p256dh,
    auth: keys.auth,
    deviceName: deviceName || null,
    ...toOwnerFields(owner),
  };

  let observed: PushSubscription | null | undefined;
  for (let attempt = 1; ; attempt += 1) {
    const canonical = await prisma.pushSubscription.findUnique({ where: { endpoint } });
    await ensureEndpointIdentities();
    const aliases = await legacyAliases(prisma, endpoint);
    const rows = canonical ? [canonical, ...aliases] : aliases;
    const verified = rows.filter((row) => isOwnedBy(row, owner) || holdsSubscription(row, keys));
    if (verified.length !== rows.length) {
      // A holder of one of two inconsistent legacy records can renew its browser endpoint,
      // but it cannot claim or erase the other owner's record.
      return {
        outcome: verified.some((row) => holdsSubscription(row, keys)) ? "ambiguous" : "forbidden",
      };
    }
    const existing =
      canonical ??
      aliases.find((row) => holdsSubscription(row, keys)) ??
      aliases.find((row) => isOwnedBy(row, owner)) ??
      null;
    // A CAS conflict may reflect a different session winning the device. Only retry if the
    // original binding still exists, or the requested binding has already been established.
    if (observed !== undefined && !sameRetryBinding(observed, existing, owner, keys)) {
      return { outcome: "conflict" };
    }
    if (observed === undefined) observed = existing;
    if (existing && !isOwnedBy(existing, owner) && !holdsSubscription(existing, keys)) {
      return { outcome: "forbidden" };
    }

    const sameBinding =
      !!existing && isOwnedBy(existing, owner) && holdsSubscription(existing, keys);
    const priorEpoch = existing?.bindingEpoch;
    // Requests prepared by an older browser session must not become a fresh takeover simply
    // because they reach the database after the new session's binding has already committed.
    if (priorEpoch && (!requestedEpoch || requestedEpoch <= priorEpoch) && !sameBinding)
      return { outcome: "conflict" };
    if (existing && priorEpoch && requestedEpoch && requestedEpoch < priorEpoch && sameBinding)
      return { outcome: "updated", subscription: existing };
    // A delayed refresh made before activation must not overwrite support already proved by
    // the same browser binding. A different owner or key starts with its own capability.
    const protocol =
      owner.kind === "tutor" && (requestedEpoch || (sameBinding && priorEpoch))
        ? Math.max(newsProtocol ?? 0, sameBinding ? (existing?.newsProtocol ?? 0) : 0)
        : 0;
    let bound: PushSubscription | null;
    try {
      bound = await prisma.$transaction(async (tx) => {
        await lockEndpoint(tx, identity);
        if (bindingEpoch !== undefined && !isCurrentPushBindingEpoch(bindingEpoch)) return null;
        const latest = await tx.pushEndpointEpoch.findMany({
          where: { identity: { in: [identity, credentialIdentity] } },
        });
        if (!sameBinding && latest.some(({ epoch }) => !requestedEpoch || requestedEpoch <= epoch))
          return null;
        const subscription = existing
          ? await tx.pushSubscription.update({
              // The owner and keys checked above must still match when the update runs.
              where: { ...endpointBindingFilter(existing), newsProtocol: existing.newsProtocol },
              data: {
                ...data,
                endpoint,
                bindingEpoch: requestedEpoch ?? priorEpoch ?? null,
                newsProtocol: protocol,
                createdAt: new Date(),
                bindingVersion: !sameBinding ? { increment: 1 } : undefined,
              },
            })
          : await tx.pushSubscription.create({
              data: { ...data, endpoint, newsProtocol: protocol, bindingEpoch: requestedEpoch },
            });
        const duplicates = aliases.filter((row) => row.id !== subscription.id);
        if (duplicates.length)
          await tx.pushSubscription.deleteMany({
            where: { OR: duplicates.map(endpointBindingFilter) },
          });
        await recordEndpointEpoch(tx, identity, subscription.bindingEpoch);
        return subscription;
      });
    } catch (error) {
      if (
        attempt >= MAX_PUSH_SUBSCRIPTION_BIND_ATTEMPTS ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        !["P2025", "P2002"].includes(error.code)
      ) {
        throw error;
      }
      continue;
    }

    if (!bound) return { outcome: "conflict" };
    await dropSurplusSubscriptions(owner, bound.id);
    return { outcome: existing ? "updated" : "created", subscription: bound };
  }
};
