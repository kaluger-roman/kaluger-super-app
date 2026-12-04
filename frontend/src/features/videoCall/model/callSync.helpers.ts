import type { CallNotificationOpen } from "./callNotificationOpen.types";
import { CALL_ROLES } from "./callPresence.constants";
import type { CallStateReceived } from "./callResume.types";
import type {
  NotificationAnswerSource,
  NotificationOutcome,
  NotificationTransportSource,
  NotificationTransportUnavailable,
  ReplyCheck,
  ReplyCheckSource,
  StaleAcceptSource,
} from "./callSync.types";
import type { CallRole } from "./signaling.types";
import { sendToRoles, toSyncMessage } from "./transport.helpers";

// Resolves with the roles the request went out on.
export const requestCallSync = (roles: readonly CallRole[]): CallRole[] =>
  sendToRoles(roles, toSyncMessage());

// Check the local call and the notification recipient. A notification from an older worker has
// no recipient, so every socket asked needs a liveness check.
export const toReplyCheck = (
  { role, notification, recipient = null, generation }: ReplyCheckSource,
  synced: readonly CallRole[]
): ReplyCheck | null => {
  const roles = synced.filter(
    (asked) =>
      asked === role || (notification !== null && (recipient === null || recipient === asked))
  );
  return roles.length > 0 ? { roles, generation: generation + 1 } : null;
};

// A socket that comes back while the page is hidden asks only about the page's own call: a call
// the page does not have is brought back once someone looks at the screen.
export const toReadySync = (
  { visible, role }: { visible: boolean; role: CallRole | null },
  ready: CallRole
): CallRole[] | null => (visible || role === ready ? [ready] : null);

// An accept of a call the page does not hold is not hung up: call_state decides it (restore, or
// the page repeats its own end signal). A hidden page without a call of the role does not ask: it
// would take the call with camera and sound where nobody looks; it asks once it is looked at.
export const toStaleAcceptSync = (
  { visible, role, pending }: StaleAcceptSource,
  accepted: CallRole
): CallRole[] | null =>
  pending.includes(accepted) ? null : toReadySync({ visible, role }, accepted);

export const withRoles = (pending: CallRole[], added: readonly CallRole[]): CallRole[] => [
  ...pending.filter((role) => !added.includes(role)),
  ...added,
];

export const withoutRole = (pending: CallRole[], removed: CallRole): CallRole[] =>
  pending.includes(removed) ? pending.filter((role) => role !== removed) : pending;

export const toNotificationTransportLoss = (
  { asked, recipient, ambiguous, reconnects }: NotificationTransportSource,
  { role, displaced, sessionChanged }: NotificationTransportUnavailable
) => {
  const wasAsked = asked.includes(role);
  const attempt = reconnects[role];
  const isCandidate = displaced && wasAsked && attempt === undefined;
  const canIdentifyRole =
    recipient === role || (recipient === null && !ambiguous && asked.length === 1);
  return {
    role,
    canReconnect: isCandidate && canIdentifyRole,
    reconnectFailed:
      attempt === "waiting" ||
      attempt === "resuming" ||
      (isCandidate && recipient === null && !canIdentifyRole) ||
      (sessionChanged === true && (recipient === role || wasAsked)),
  };
};

export const toNotificationSyncRoles = (
  callRole: CallRole | null,
  { recipient }: CallNotificationOpen
): readonly CallRole[] => {
  if (recipient === null) return CALL_ROLES;
  if (callRole === null || callRole === recipient) return [recipient];
  return [recipient, callRole];
};

// A tab may hold two sessions: the answer of one role without the call settles nothing while the
// other role, asked too, may still bring it.
export const toNotificationOutcome = (
  { pending, asked, recipient = null, reconnects }: NotificationAnswerSource,
  { role, call }: CallStateReceived
): NotificationOutcome | null => {
  if (pending === null || (recipient !== null && recipient !== role)) return null;
  if (call?.callId === pending) return "matched";
  if (recipient === null && withoutRole(asked, role).length > 0) return null;
  const roles = recipient === null ? CALL_ROLES : [recipient];
  return roles.some((other) => reconnects?.[other] === "unavailable") ? "unavailable" : "stale";
};
