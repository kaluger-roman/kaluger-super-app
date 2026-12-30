import { createEffect, createEvent, sample } from "effector";

import { notificationsModel, studentUserModel, userModel } from "@entities";
import { browserSessionModel, isCurrentSession, readBrowserSession } from "@shared";
import type { SessionRole } from "@shared";

import { LOGOUT_CLEANUP_TIMEOUT_MS } from "./sessionCleanup.constants";
import {
  removeDeviceSubscription,
  removeExpiredSubscription,
  withTimeout,
} from "./sessionCleanup.helpers";
import type { CleanupParams } from "./sessionCleanup.types";

export const tutorLogoutConfirmed = createEvent();
export const studentLogoutRequested = createEvent();
// Fires once per logout, before the session's token is dropped: the app ends a call in progress.
export const logoutStarted = createEvent<SessionRole>();

const removeExpiredSubscriptionFx = createEffect(removeExpiredSubscription);

// Never fails: the logout happens whatever the cleanup managed to do.
export const cleanupFx = createEffect(async (params: CleanupParams): Promise<void> => {
  try {
    await withTimeout(removeDeviceSubscription(params), LOGOUT_CLEANUP_TIMEOUT_MS);
  } catch {
    // Best effort.
  }
});

sample({
  clock: [
    browserSessionModel.sessionExpired,
    browserSessionModel.sessionRestored.filter({ fn: (session) => session === null }),
  ],
  source: notificationsModel.$serviceWorkerRegistration,
  target: removeExpiredSubscriptionFx,
});

sample({
  clock: tutorLogoutConfirmed,
  source: cleanupFx.pending,
  filter: (pending) => !pending,
  fn: (): SessionRole => "tutor",
  target: logoutStarted,
});
sample({
  clock: studentLogoutRequested,
  source: cleanupFx.pending,
  filter: (pending) => !pending,
  fn: (): SessionRole => "student",
  target: logoutStarted,
});

sample({
  clock: logoutStarted,
  filter: (role) => role === "tutor",
  fn: () => undefined,
  target: notificationsModel.automaticPushSubscriptionCancelled,
});

sample({
  clock: logoutStarted,
  source: {
    registration: notificationsModel.$serviceWorkerRegistration,
    session: browserSessionModel.$tabSession,
  },
  fn: ({ registration, session }, role): CleanupParams => ({ role, registration, session }),
  target: cleanupFx,
});

sample({
  clock: cleanupFx.finally,
  filter: ({ params }) =>
    params.role === "tutor" &&
    (params.session ? isCurrentSession(params.session) : !readBrowserSession()),
  fn: () => undefined,
  target: userModel.logoutUser,
});
sample({
  clock: cleanupFx.finally,
  filter: ({ params }) =>
    params.role === "student" &&
    (params.session ? isCurrentSession(params.session) : !readBrowserSession()),
  fn: () => undefined,
  target: studentUserModel.studentLoggedOut,
});
