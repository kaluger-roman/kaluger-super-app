import {
  matchesSession,
  notificationsApi,
  readRequestBrowserSession,
  studentPushApi,
} from "@shared";

import type { CleanupParams } from "./sessionCleanup.types";

export const withTimeout = <T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

// FR-024: stop receiving this account's notifications even if the request times out.
export const removeDeviceSubscription = async ({
  role,
  registration,
  session,
}: CleanupParams): Promise<void> => {
  const isCurrent = () => {
    const stored = readRequestBrowserSession();
    return session ? matchesSession(session, stored) : stored === null;
  };
  if (!registration || !isCurrent()) return;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  const canSend = isCurrent();
  if (!canSend && readRequestBrowserSession() !== null) return;

  // The lookup can finish after the logout timeout while the old document is still alive.
  const localCleanup = subscription.unsubscribe();
  if (!canSend) {
    await localCleanup;
    return;
  }

  const api = role === "tutor" ? notificationsApi : studentPushApi;
  await Promise.allSettled([localCleanup, api.unsubscribe(subscription.endpoint)]);
};
