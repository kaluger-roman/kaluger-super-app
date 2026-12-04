import { combine, createEffect, createEvent, createStore, sample } from "effector";

import { studentUserModel } from "@entities/studentUser";
import { userModel } from "@entities/user";

import * as callModel from "./call.model";
import { readOpenedCall, takeCallIdFromUrl } from "./callNotificationOpen.helpers";
import type { CallNotificationOpen } from "./callNotificationOpen.types";
import type { CallRole } from "./signaling.types";

// The call of the tapped notification, until the server says whether it still rings.
export const $pendingNotificationCallId = createStore<string | null>(null);
export const $pendingNotificationRecipient = createStore<CallRole | null>(null);
export const $hasTwoCallSessions = combine(
  userModel.$isAuthenticated,
  studentUserModel.$isStudentAuthenticated,
  (isTutor, isStudent) => isTutor && isStudent
);

export const notificationOpened = createEvent<string>();
export const serviceWorkerMessageReceived = createEvent<unknown>();
// The notification was tapped while the app already ran: the service worker focused this page.
export const notificationOpenedInApp = createEvent<CallNotificationOpen>();
// The tapped notification is about a call that is already over (FR-017).
export const staleCallNotificationOpened = createEvent();
// The page waits for the server's snapshot to tell whether the call of this notification still rings.
export const notificationAwaited = createEvent<CallNotificationOpen>();
const notificationOpening = createEvent<CallNotificationOpen>();

export const readCallIdFromUrlFx = createEffect(takeCallIdFromUrl);

sample({
  clock: serviceWorkerMessageReceived.map(readOpenedCall),
  filter: (notification): notification is CallNotificationOpen => notification !== null,
  target: notificationOpenedInApp,
});
sample({ clock: notificationOpenedInApp, target: notificationOpening });
sample({
  clock: readCallIdFromUrlFx.doneData,
  filter: (callId): callId is string => callId !== null,
  target: notificationOpened,
});
sample({
  clock: notificationOpened,
  fn: (callId): CallNotificationOpen => ({ callId, recipient: null }),
  target: notificationOpening,
});

// The incoming call of that notification is already on the screen: nothing to wait for. Otherwise
// the server's snapshots settle it (callSync asks and decides, callResume brings the call back).
sample({
  clock: notificationOpening,
  source: callModel.$callId,
  filter: (current, { callId }) => current !== callId,
  fn: (_, notification) => notification,
  target: notificationAwaited,
});
sample({
  clock: notificationAwaited,
  fn: ({ callId }) => callId,
  target: $pendingNotificationCallId,
});
sample({
  clock: notificationAwaited,
  fn: ({ recipient }) => recipient,
  target: $pendingNotificationRecipient,
});
sample({
  clock: $pendingNotificationCallId.updates,
  filter: (callId) => callId === null,
  fn: () => null,
  target: $pendingNotificationRecipient,
});
