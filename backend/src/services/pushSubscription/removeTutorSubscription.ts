import type { Prisma, ReminderSettings } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { isCurrentPushBindingEpoch } from "../../lib/pushBindingEpoch";
import { normalizePushEndpoint } from "../../lib/webPushEndpoint";
import type { PushUnsubscribeDto } from "../../types";
import {
  endpointBindingFilter,
  ensureEndpointIdentities,
  legacyAliases,
  lockEndpoint,
  pushEndpointIdentity,
  pushCredentialIdentity,
  recordEndpointEpoch,
} from "./endpointIdentity";
import { holdsSubscription, isOwnedBy, toOwnerFilter } from "./pushSubscription.helpers";
import type { PushSubscriptionOwner } from "./pushSubscription.types";

type RemovalSettings = Pick<
  ReminderSettings,
  "enabled" | "callNotificationsEnabled" | "newsNotificationsEnabled"
>;
type RemovalResult = {
  outcome: "removed" | "missing" | "kept";
  count: number;
};

const removeEndpoint = async (
  tx: Prisma.TransactionClient,
  owner: PushSubscriptionOwner,
  data: PushUnsubscribeDto
): Promise<RemovalResult> => {
  const endpoint = normalizePushEndpoint(data.endpoint);
  if (!endpoint) {
    const { count } = await tx.pushSubscription.deleteMany({
      where: { ...toOwnerFilter(owner), endpoint: data.endpoint },
    });
    return { outcome: count ? "removed" : "missing", count };
  }

  const identity = pushEndpointIdentity(endpoint);
  const requestedEpoch = data.bindingEpoch === undefined ? null : new Date(data.bindingEpoch);
  await lockEndpoint(tx, identity);
  if (data.bindingEpoch !== undefined && !isCurrentPushBindingEpoch(data.bindingEpoch))
    return { outcome: "kept", count: 0 };
  const canonical = await tx.pushSubscription.findUnique({ where: { endpoint } });
  const aliases = await legacyAliases(tx, endpoint);
  const rows = canonical ? [canonical, ...aliases] : aliases;
  const verified = rows.filter(
    (row) =>
      isOwnedBy(row, owner) ||
      (requestedEpoch !== null && data.keys !== undefined && holdsSubscription(row, data.keys))
  );
  if (!verified.length) {
    if (requestedEpoch && data.keys)
      await recordEndpointEpoch(tx, pushCredentialIdentity(endpoint, data.keys), requestedEpoch);
    return { outcome: "missing", count: 0 };
  }

  if (
    requestedEpoch &&
    verified.some((row) => row.bindingEpoch && requestedEpoch <= row.bindingEpoch)
  )
    return { outcome: "kept", count: 0 };

  const { count } = await tx.pushSubscription.deleteMany({
    where: { OR: verified.map(endpointBindingFilter) },
  });
  if (verified.length === rows.length) {
    // All representations were authorised. Don't let an older pending POST recreate the
    // removed live row, even if the device's native unsubscription did not complete.
    const epochs = [requestedEpoch, ...verified.map((row) => row.bindingEpoch)];
    for (const epoch of epochs) await recordEndpointEpoch(tx, identity, epoch);
  } else if (requestedEpoch && data.keys) {
    await recordEndpointEpoch(tx, pushCredentialIdentity(endpoint, data.keys), requestedEpoch);
  }
  return { outcome: count ? "removed" : "missing", count };
};

export const removeTutorSubscription = async (userId: string, data: PushUnsubscribeDto) => {
  await ensureEndpointIdentities();
  return prisma.$transaction(async (tx) => {
    const [settings] = await tx.$queryRaw<RemovalSettings[]>`
      SELECT "enabled", "callNotificationsEnabled", "newsNotificationsEnabled"
      FROM "reminder_settings" WHERE "userId" = ${userId} FOR UPDATE
    `;
    if (
      data.reason === "inactive" &&
      (!settings ||
        settings.enabled ||
        settings.callNotificationsEnabled ||
        settings.newsNotificationsEnabled)
    ) {
      return "kept" as const;
    }
    // An unmarked DELETE from an older SPA must still stop server-side delivery on logout.
    // Modern settings actions carry the reason checked above.
    const { outcome } = await removeEndpoint(tx, { kind: "tutor", id: userId }, data);
    return outcome;
  });
};

export const removeStudentSubscription = async (
  studentUserId: string,
  data: PushUnsubscribeDto
) => {
  await ensureEndpointIdentities();
  return prisma.$transaction((tx) =>
    removeEndpoint(tx, { kind: "student", id: studentUserId }, data)
  );
};
