import { isInStandaloneMode, isIos, isRecord, notificationsApi } from "@shared";
import type { SubscribeRequest, VapidKeyResponse } from "@shared";

import { PERMISSION_NOT_GRANTED_ERROR } from "./notifications.constants";
import type {
  AutoSubscribeReady,
  AutoSubscribeState,
  PushPermissionState,
  ReminderSettings,
  SubscribePushParams,
  SubscriptionSyncReady,
  SubscriptionSyncState,
} from "./notifications.types";

export const hasPushSubscriptionApis = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.PushManager !== "undefined" &&
  "serviceWorker" in window.navigator;

export const isWebPushSupported = (): boolean =>
  hasPushSubscriptionApis() &&
  typeof window.Notification !== "undefined" &&
  (!isIos() || isInStandaloneMode());

export const readPushPermission = (): PushPermissionState =>
  typeof window === "undefined" ? "default" : (window.Notification?.permission ?? "default");

export const toggleInterval = (
  settings: ReminderSettings,
  interval: number
): Partial<ReminderSettings> => {
  const newIntervals = settings.intervals.includes(interval)
    ? settings.intervals.filter((i) => i !== interval)
    : [...settings.intervals, interval];

  return { intervals: newIntervals };
};

const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

export const readTutorTokenOwner = (token: string | null): string | null => {
  const encoded = token?.split(".")[1];
  if (!encoded) return null;

  try {
    const payload: unknown = JSON.parse(new TextDecoder().decode(urlBase64ToUint8Array(encoded)));
    return isRecord(payload) && typeof payload.userId === "string" ? payload.userId : null;
  } catch {
    return null;
  }
};

export const toSubscribeRequest = (subscription: PushSubscription): SubscribeRequest => {
  const { keys } = subscription.toJSON();
  return {
    subscription: {
      endpoint: subscription.endpoint,
      keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" },
    },
  };
};

const subscriptionForKey = async (
  { registration, vapidKey }: SubscribePushParams,
  subscription: PushSubscription | null,
  ensureActive?: () => void
): Promise<PushSubscription> => {
  ensureActive?.();
  const savedKey = subscription?.options?.applicationServerKey;
  if (subscription && !savedKey) return subscription;
  const applicationServerKey = urlBase64ToUint8Array(vapidKey);
  if (subscription && savedKey) {
    const savedBytes = new Uint8Array(savedKey);
    if (
      savedBytes.length === applicationServerKey.length &&
      savedBytes.every((byte, index) => byte === applicationServerKey[index])
    ) {
      return subscription;
    }
    // Push services bind the subscription to the public key used to create it.
    await subscription.unsubscribe();
    ensureActive?.();
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
};

// Must start inside the click that asked for it, or the browser does not show its permission dialog.
export const subscribeDevice = async (
  params: SubscribePushParams,
  sendSubscription: (request: SubscribeRequest) => Promise<unknown>,
  ensureActive?: () => void
): Promise<PushPermissionState> => {
  ensureActive?.();
  const permission = (await Notification.requestPermission()) as PushPermissionState;
  if (permission !== "granted") return permission;
  // The browser's promises cannot be cancelled. Check again before the next operation.
  ensureActive?.();
  const existing = await params.registration.pushManager.getSubscription();
  const subscription = await subscriptionForKey(params, existing, ensureActive);
  ensureActive?.();
  await sendSubscription(toSubscribeRequest(subscription));
  return permission;
};

export const subscribeTutorDevice = async (
  params: SubscribePushParams,
  sendSubscription = notificationsApi.subscribe,
  ensureActive?: () => void
): Promise<void> => {
  const permission = await subscribeDevice(params, sendSubscription, ensureActive);
  if (permission !== "granted") throw new Error(PERMISSION_NOT_GRANTED_ERROR);
};

// The browser keeps its subscription across logins: sending it again binds the device to the
// account signed in now (the server re-binds the endpoint to whoever proves to hold it).
export const syncDevice = async (
  params: SubscribePushParams,
  sendSubscription: (request: SubscribeRequest) => Promise<unknown>
): Promise<boolean> => {
  const existing = await params.registration.pushManager.getSubscription();
  if (!existing) return false;
  const subscription = await subscriptionForKey(params, existing);
  await sendSubscription(toSubscribeRequest(subscription));
  return true;
};

// The browser subscription goes after the server's, so a server that missed the request gets
// "gone" on the next push and drops the row. A server error the caller does not ignore keeps both.
export const removeDevice = async (
  registration: ServiceWorkerRegistration,
  unsubscribe: (endpoint: string) => Promise<unknown>,
  isIgnorable: (error: unknown) => boolean = () => false
): Promise<void> => {
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  try {
    await unsubscribe(subscription.endpoint);
  } catch (error) {
    if (!isIgnorable(error)) throw error;
  }
  await subscription.unsubscribe();
};

// Reminders may ask for the permission on start, as before; calls alone only bring back a
// subscription the device already allowed (FR-021: no new permission requests on opening the app).
export const shouldAutoSubscribe = (state: AutoSubscribeState): state is AutoSubscribeReady => {
  const {
    attempted,
    pushSupported,
    isTutorSession,
    settingsLoaded,
    settings,
    subscribed,
    permission,
  } = state;
  if (!pushSupported || attempted || !isTutorSession || !settingsLoaded || subscribed) return false;
  if (state.vapidKey === null || state.reg === null) return false;
  return settings.enabled || (settings.callNotificationsEnabled && permission === "granted");
};

// A subscription the browser already holds may still be bound to the account signed in before (a
// student or another tutor): it is sent again once per tutor session while reminders or calls use it.
export const shouldSyncSubscription = (
  state: SubscriptionSyncState
): state is SubscriptionSyncReady => {
  const {
    synced,
    pushSupported,
    isTutorSession,
    settingsLoaded,
    settings,
    subscribed,
    permission,
  } = state;
  if (!pushSupported || synced || !isTutorSession || !settingsLoaded || !subscribed) return false;
  if (permission !== "granted" || state.reg === null || state.vapidKey === null) return false;
  return settings.enabled || settings.callNotificationsEnabled;
};

// The server may send an empty key with `configured: false` (a blank VAPID variable): then push is
// off (FR-025), whatever the key field holds.
export const toVapidKey = ({ vapidPublicKey, configured }: VapidKeyResponse): string | null =>
  configured && vapidPublicKey ? vapidPublicKey : null;
