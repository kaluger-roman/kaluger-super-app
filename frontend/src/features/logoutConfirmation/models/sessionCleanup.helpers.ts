import { subscriptionKeys } from "@entities/notifications";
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
  const keys = subscriptionKeys(subscription);
  const localCleanup = subscription.unsubscribe();
  if (!canSend) {
    await localCleanup;
    return;
  }

  const remoteCleanup =
    role === "tutor"
      ? notificationsApi.unsubscribe(subscription.endpoint, "logout", keys)
      : studentPushApi.unsubscribe(subscription.endpoint, keys);
  await Promise.allSettled([localCleanup, remoteCleanup]);
};

// A 401 can end the session before the service worker was registered in this tab.
export const removeExpiredSubscription = async (registration: ServiceWorkerRegistration | null) => {
  if (readRequestBrowserSession()) return;
  const worker = registration ?? (await navigator.serviceWorker?.getRegistration?.());
  for (let attempt = 0; attempt < 3; attempt++) {
    if (readRequestBrowserSession()) return;
    const subscription = await worker?.pushManager?.getSubscription();
    if (!subscription || readRequestBrowserSession()) return;
    try {
      if (await subscription.unsubscribe()) return;
    } catch {
      // Retry the local-only cleanup; never send a request using an expired credential.
    }
  }
};
