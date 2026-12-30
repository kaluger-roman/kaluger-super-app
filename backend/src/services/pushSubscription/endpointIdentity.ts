import { createHash } from "node:crypto";
import type { Prisma, PushSubscription } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { PUSH_BINDING_EPOCH_WINDOW_MS } from "../../lib/pushBindingEpoch";
import type { PushSubscriptionDto } from "../../types";
import { normalizePushEndpoint } from "../../lib/webPushEndpoint";

type SubscriptionDatabase = Pick<Prisma.TransactionClient, "pushSubscription">;

const IDENTITY_BATCH_SIZE = 100;
let backfill: Promise<void> | null = null;

export const pushEndpointIdentity = (endpoint: string) =>
  createHash("sha256").update(endpoint).digest("hex");

// A DELETE before the first POST has no server record to prove ownership against.
// Its fence is scoped to the supplied credentials, so other keys cannot be blocked.
export const pushCredentialIdentity = (
  endpoint: string,
  keys: PushSubscriptionDto["subscription"]["keys"]
) =>
  createHash("sha256")
    .update(JSON.stringify(["push-credential", endpoint, keys.p256dh, keys.auth]))
    .digest("hex");

// Process each legacy address once. Only the ID and URL are needed for normalization,
// and future lookups use the indexed identity instead of loading every owner's keys.
const backfillEndpointIdentities = async () => {
  for (;;) {
    const rows = await prisma.pushSubscription.findMany({
      where: { endpointIdentity: null },
      select: { id: true, endpoint: true },
      orderBy: { id: "asc" },
      take: IDENTITY_BATCH_SIZE,
    });
    if (!rows.length) return;
    await prisma.$transaction(
      rows.map(({ id, endpoint }) => {
        const canonical = normalizePushEndpoint(endpoint);
        return prisma.pushSubscription.updateMany({
          where: { id, endpoint, endpointIdentity: null },
          data: { endpointIdentity: canonical ? pushEndpointIdentity(canonical) : "invalid" },
        });
      })
    );
  }
};

export const ensureEndpointIdentities = () => {
  if (!backfill) {
    backfill = backfillEndpointIdentities().finally(() => {
      backfill = null;
    });
  }
  return backfill;
};

export const legacyAliases = async (db: SubscriptionDatabase, endpoint: string) => {
  const aliases = await db.pushSubscription.findMany({
    where: {
      endpointIdentity: pushEndpointIdentity(endpoint),
      bindingEpoch: null,
      endpoint: { not: endpoint },
    },
  });
  return aliases.filter((row) => normalizePushEndpoint(row.endpoint) === endpoint);
};

export const endpointBindingFilter = (row: PushSubscription) => ({
  id: row.id,
  endpoint: row.endpoint,
  bindingVersion: row.bindingVersion,
  bindingEpoch: row.bindingEpoch,
  userId: row.userId,
  studentUserId: row.studentUserId,
  p256dh: row.p256dh,
  auth: row.auth,
});

// Serialize changes to one endpoint, including a deletion when no live row will remain.
export const lockEndpoint = async (tx: Prisma.TransactionClient, identity: string) => {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${identity}, 0))`;
};

export const recordEndpointEpoch = async (
  tx: Prisma.TransactionClient,
  identity: string,
  epoch: Date | null
) => {
  if (!epoch) return;
  await tx.$executeRaw`
    INSERT INTO "push_endpoint_epochs" ("identity", "epoch") VALUES (${identity}, ${epoch})
    ON CONFLICT ("identity") DO UPDATE
    SET "epoch" = GREATEST("push_endpoint_epochs"."epoch", EXCLUDED."epoch"), "recordedAt" = CURRENT_TIMESTAMP
  `;
};

export const prunePushEndpointEpochs = (now = Date.now()) => {
  const cutoff = new Date(now - PUSH_BINDING_EPOCH_WINDOW_MS);
  return prisma.pushEndpointEpoch.deleteMany({
    where: { recordedAt: { lt: cutoff }, epoch: { lt: cutoff } },
  });
};
