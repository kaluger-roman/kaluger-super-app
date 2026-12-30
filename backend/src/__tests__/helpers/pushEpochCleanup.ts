import { prisma } from "../../lib/prisma";
import { normalizePushEndpoint } from "../../lib/webPushEndpoint";
import {
  pushCredentialIdentity,
  pushEndpointIdentity,
} from "../../services/pushSubscription/endpointIdentity";
import type { PushSubscriptionDto } from "../../types";

type CredentialClaim = { endpoint: string; keys: PushSubscriptionDto["subscription"]["keys"] };

// Global epoch rows have no owner FK. Delete only the identities owned by this test fixture.
export const deletePushEpochsForTest = async (
  endpoints: Iterable<string>,
  credentialClaims: CredentialClaim[] = []
) => {
  const identities = new Set<string>();
  for (const raw of endpoints) {
    const endpoint = normalizePushEndpoint(raw);
    if (endpoint) identities.add(pushEndpointIdentity(endpoint));
  }
  for (const claim of credentialClaims) {
    const endpoint = normalizePushEndpoint(claim.endpoint);
    if (endpoint) identities.add(pushCredentialIdentity(endpoint, claim.keys));
  }
  if (identities.size)
    await prisma.pushEndpointEpoch.deleteMany({ where: { identity: { in: [...identities] } } });
};
