import { combine, createEvent, createStore, sample } from "effector";

import * as callModel from "./call.model";
import * as callNotificationOpenModel from "./callNotificationOpen.model";
import { CALL_ROLES } from "./callPresence.constants";
import * as callResumeModel from "./callResume.model";
import {
  toNotificationOutcome,
  toNotificationSyncRoles,
  toNotificationTransportLoss,
  withoutRole,
  withRoles,
} from "./callSync.helpers";
import * as callSyncModel from "./callSync.model";
import type { NotificationReconnects, NotificationTransportUnavailable } from "./callSync.types";
import type { CallRole } from "./signaling.types";

// A tapped notification may replace a socket once per role. Its reply is still outstanding
// while the replacement connects, even though no call_sync can be sent on that socket yet.
export const $notificationReconnects = createStore<NotificationReconnects>({});
export const $ambiguousNotification = createStore(false);
// A transport can close before answering. It still owns a share of the notification until it
// answers or its recovery fails, even though its old transport request has been removed.
const $notificationRequestedRoles = createStore<CallRole[]>([]);
export const $notificationPendingRoles = combine(
  $notificationRequestedRoles,
  $notificationReconnects,
  (asked, reconnects) =>
    withRoles(
      asked,
      CALL_ROLES.filter((role) => reconnects[role] === "waiting" || reconnects[role] === "resuming")
    )
);

export const notificationReconnectStarted = createEvent<CallRole>();
export const notificationResumeStarted = createEvent<CallRole>();
export const notificationTransportUnavailable = createEvent<NotificationTransportUnavailable>();

const notificationTransportLost = sample({
  clock: notificationTransportUnavailable,
  source: {
    pending: callNotificationOpenModel.$pendingNotificationCallId,
    asked: $notificationPendingRoles,
    recipient: callNotificationOpenModel.$pendingNotificationRecipient,
    ambiguous: $ambiguousNotification,
    reconnects: $notificationReconnects,
  },
  filter: ({ pending }) => pending !== null,
  fn: toNotificationTransportLoss,
});
export const notificationReconnectRequested = sample({
  clock: notificationTransportLost,
  filter: ({ canReconnect }) => canReconnect,
  fn: ({ role }) => role,
});
const notificationReconnectFailed = sample({
  clock: notificationTransportLost,
  filter: ({ reconnectFailed }) => reconnectFailed,
  fn: ({ role }) => role,
});
const notificationAbandoned = sample({
  clock: notificationReconnectFailed,
  source: {
    roles: $notificationPendingRoles,
    recipient: callNotificationOpenModel.$pendingNotificationRecipient,
  },
  filter: ({ roles, recipient }, role) =>
    recipient === role || (recipient === null && withoutRole(roles, role).length === 0),
});

sample({
  clock: notificationReconnectStarted,
  source: $notificationReconnects,
  fn: (reconnects, role): NotificationReconnects => ({ ...reconnects, [role]: "waiting" }),
  target: $notificationReconnects,
});
sample({
  clock: notificationResumeStarted,
  source: $notificationReconnects,
  fn: (reconnects, role): NotificationReconnects => ({ ...reconnects, [role]: "resuming" }),
  target: $notificationReconnects,
});
sample({
  clock: notificationReconnectFailed,
  source: $notificationReconnects,
  fn: (reconnects, role): NotificationReconnects => ({ ...reconnects, [role]: "unavailable" }),
  target: $notificationReconnects,
});
sample({
  clock: callResumeModel.callStateReceived,
  source: $notificationReconnects,
  filter: (reconnects, { role }) => reconnects[role] !== undefined,
  fn: (reconnects, { role }): NotificationReconnects => ({ ...reconnects, [role]: "answered" }),
  target: $notificationReconnects,
});

sample({
  clock: callNotificationOpenModel.notificationAwaited,
  source: callModel.$callRole,
  fn: toNotificationSyncRoles,
  target: callSyncModel.syncRequested,
});
sample({
  clock: callSyncModel.syncCallFx.doneData,
  source: {
    pending: callNotificationOpenModel.$pendingNotificationCallId,
    recipient: callNotificationOpenModel.$pendingNotificationRecipient,
    asked: $notificationRequestedRoles,
  },
  filter: ({ pending }) => pending !== null,
  fn: ({ asked, recipient }, roles) =>
    withRoles(
      asked,
      roles.filter((role) => recipient === null || recipient === role)
    ),
  target: $notificationRequestedRoles,
});
sample({
  clock: callResumeModel.callStateReceived,
  source: $notificationRequestedRoles,
  fn: (asked, { role }) => withoutRole(asked, role),
  target: $notificationRequestedRoles,
});
sample({
  clock: notificationReconnectFailed,
  source: $notificationRequestedRoles,
  fn: withoutRole,
  target: $notificationRequestedRoles,
});
sample({
  clock: callNotificationOpenModel.$pendingNotificationCallId.updates,
  fn: (): CallRole[] => [],
  target: $notificationRequestedRoles,
});
sample({
  clock: callNotificationOpenModel.notificationAwaited,
  source: callNotificationOpenModel.$hasTwoCallSessions,
  fn: (hasBoth, { recipient }) => hasBoth && recipient === null,
  target: $ambiguousNotification,
});
sample({
  clock: $notificationRequestedRoles.updates,
  filter: (roles) => roles.length > 1,
  fn: () => true,
  target: $ambiguousNotification,
});
sample({
  clock: callNotificationOpenModel.$pendingNotificationCallId.updates,
  filter: (pending) => pending === null,
  fn: () => false,
  target: $ambiguousNotification,
});
const notificationAnswers = {
  pending: callNotificationOpenModel.$pendingNotificationCallId,
  asked: $notificationPendingRoles,
  recipient: callNotificationOpenModel.$pendingNotificationRecipient,
  reconnects: $notificationReconnects,
};
// The set of outstanding roles may still include the role that just answered.
const notificationSettled = sample({
  clock: sample({
    clock: callResumeModel.callStateReceived,
    source: notificationAnswers,
    fn: toNotificationOutcome,
  }),
  filter: (outcome) => outcome !== null,
});
sample({
  clock: [notificationSettled, notificationAbandoned],
  fn: () => null,
  target: callNotificationOpenModel.$pendingNotificationCallId,
});
sample({
  clock: callNotificationOpenModel.$pendingNotificationCallId.updates,
  fn: () => ({}),
  target: $notificationReconnects,
});
sample({
  clock: notificationSettled,
  filter: (outcome) => outcome === "stale",
  fn: () => undefined,
  target: callNotificationOpenModel.staleCallNotificationOpened,
});
