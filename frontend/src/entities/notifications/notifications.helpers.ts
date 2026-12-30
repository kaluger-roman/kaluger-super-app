import { isAxiosError } from "axios";

import {
  getTabRequestSignal,
  getTutorToken,
  isInStandaloneMode,
  isIos,
  isRecord,
  matchesSession,
  notificationsApi,
  readRequestBrowserSession,
} from "@shared";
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
  SubscriptionCleanupState,
  CancelledRestorationState,
  AutoSubscribePushParams,
  NewsDeviceConfirmation,
} from "./notifications.types";

export const hasSubscribeParams = (
  params: SubscribePushParams | null
): params is SubscribePushParams => params !== null;

export const hasActiveCategory = (settings: ReminderSettings): boolean =>
  settings.enabled || settings.callNotificationsEnabled || settings.newsNotificationsEnabled;

// Browser push promises outlive the session and cannot be cancelled by Axios.
const deviceSessionGuard = () => {
  const signal = getTabRequestSignal();
  const session = readRequestBrowserSession();
  return () => {
    signal.throwIfAborted();
    const current = readRequestBrowserSession();
    if (session ? !matchesSession(session, current) : current !== null) {
      throw new Error("Сессия изменена");
    }
  };
};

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

// The explicitly versioned active worker, rather than the SPA version, determines support.
export const hasNewsWorker = (
  registration: ServiceWorkerRegistration | null | undefined
): boolean => {
  const activeUrl = registration?.active?.scriptURL;
  if (!activeUrl) return false;
  const url = new URL(activeUrl);
  return url.pathname === "/push-sw.js" && url.searchParams.get("news") === "1";
};

const endpointIdentity = (endpoint: string) => {
  try {
    const url = new URL(endpoint);
    if (!url.hash) url.hash = "";
    if (!url.search) url.search = "";
    return url.href;
  } catch {
    return endpoint;
  }
};

export const confirmNewsDevice = async (
  registration: ServiceWorkerRegistration
): Promise<NewsDeviceConfirmation> => {
  if (!hasNewsWorker(registration)) return { ready: false, bound: null };
  const ensureActive = deviceSessionGuard();
  const subscription = await registration.pushManager.getSubscription();
  ensureActive();
  if (!subscription) return { ready: false, bound: false };
  const { subscriptions } = await notificationsApi.getSubscriptions();
  ensureActive();
  const bound = subscriptions.find(
    ({ endpoint }) => endpointIdentity(endpoint) === endpointIdentity(subscription.endpoint)
  );
  return { ready: hasNewsWorker(registration) && bound?.newsProtocol === 1, bound: !!bound };
};

export const subscriptionKeys = (
  subscription: PushSubscription
): SubscribeRequest["subscription"]["keys"] | undefined => {
  const keys = subscription.toJSON?.().keys;
  return keys?.p256dh && keys.auth ? { p256dh: keys.p256dh, auth: keys.auth } : undefined;
};

export const toSubscribeRequest = (
  subscription: PushSubscription,
  registration?: ServiceWorkerRegistration
): SubscribeRequest => {
  const keys = subscriptionKeys(subscription);
  const newsProtocol = registration?.active?.scriptURL
    ? hasNewsWorker(registration)
      ? 1
      : 0
    : undefined;
  return {
    subscription: {
      endpoint: subscription.endpoint,
      keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" },
    },
    ...(newsProtocol !== undefined && { newsProtocol }),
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

const isAmbiguousEndpoint = (error: unknown) =>
  isAxiosError(error) &&
  error.response?.status === 409 &&
  isRecord(error.response.data) &&
  error.response.data.code === "ENDPOINT_AMBIGUOUS";

// A conflicting ownership update is retried only by a still-current browser session.
const sendCurrentSubscription = async (
  request: SubscribeRequest,
  send: (request: SubscribeRequest) => Promise<unknown>,
  ensureActive: () => void
) => {
  try {
    await send(request);
  } catch (error) {
    ensureActive();
    if (!isAxiosError(error) || error.response?.status !== 409 || isAmbiguousEndpoint(error))
      throw error;
    await send(request);
  }
};

const bindCurrentDevice = async (
  subscription: PushSubscription,
  params: SubscribePushParams,
  send: (request: SubscribeRequest) => Promise<unknown>,
  ensureActive: () => void
) => {
  try {
    await sendCurrentSubscription(
      toSubscribeRequest(subscription, params.registration),
      send,
      ensureActive
    );
  } catch (error) {
    if (!isAmbiguousEndpoint(error)) throw error;
    // Inconsistent old records cannot be reconciled by one holder's keys. Renew the actual
    // browser endpoint so both accounts keep control over their own records.
    ensureActive();
    await subscription.unsubscribe();
    ensureActive();
    const current = await params.registration.pushManager.getSubscription();
    if (current && endpointIdentity(current.endpoint) === endpointIdentity(subscription.endpoint))
      throw error;
    const renewed = await subscriptionForKey(params, current, ensureActive);
    ensureActive();
    await sendCurrentSubscription(
      toSubscribeRequest(renewed, params.registration),
      send,
      ensureActive
    );
  }
  ensureActive();
};

// Must start inside the click that asked for it, or the browser does not show its permission dialog.
export const subscribeDevice = async (
  params: SubscribePushParams,
  sendSubscription: (request: SubscribeRequest) => Promise<unknown>,
  ensureActive = deviceSessionGuard()
): Promise<PushPermissionState> => {
  ensureActive();
  const permission =
    Notification.permission === "default" && params.mayPrompt !== false
      ? await Notification.requestPermission()
      : Notification.permission;
  if (permission !== "granted") return permission;
  // The browser's promises cannot be cancelled. Check again before the next operation.
  ensureActive();
  const existing = await params.registration.pushManager.getSubscription();
  const subscription = await subscriptionForKey(params, existing, ensureActive);
  ensureActive();
  await bindCurrentDevice(subscription, params, sendSubscription, ensureActive);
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
  const checkSession = deviceSessionGuard();
  const ensureActive = () => {
    checkSession();
    params.controller?.signal.throwIfAborted();
  };
  ensureActive();
  const existing = await params.registration.pushManager.getSubscription();
  ensureActive();
  if (!existing) return false;
  const subscription = await subscriptionForKey(params, existing, ensureActive);
  ensureActive();
  await bindCurrentDevice(subscription, params, sendSubscription, ensureActive);
  return true;
};

// The browser subscription goes after the server's, so a server that missed the request gets
// "gone" on the next push and drops the row. A server error the caller does not ignore keeps both.
export const removeDevice = async (
  registration: ServiceWorkerRegistration,
  unsubscribe: (
    endpoint: string,
    keys?: SubscribeRequest["subscription"]["keys"]
  ) => Promise<unknown>,
  isIgnorable: (error: unknown) => boolean = () => false
): Promise<false | void> => {
  const ensureActive = deviceSessionGuard();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  ensureActive();
  try {
    if ((await unsubscribe(subscription.endpoint, subscriptionKeys(subscription))) === false)
      return false;
  } catch (error) {
    if (!isIgnorable(error)) throw error;
  }
  ensureActive();
  if (!(await subscription.unsubscribe())) {
    const current = await registration.pushManager.getSubscription();
    if (current && endpointIdentity(current.endpoint) === endpointIdentity(subscription.endpoint))
      throw new Error("Не удалось отключить устройство");
  }
};

// Reminders may ask for the permission on start, as before; calls and news only bring back a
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
  return (
    permission !== "denied" &&
    (settings.enabled || (hasActiveCategory(settings) && permission === "granted"))
  );
};

// A subscription the browser already holds may still be bound to the account signed in before (a
// student or another tutor): it is sent again once per tutor session while any category uses it.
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
  return hasActiveCategory(settings);
};

// The server may send an empty key with `configured: false` (a blank VAPID variable): then push is
// off (FR-025), whatever the key field holds.
export const toVapidKey = ({ vapidPublicKey, configured }: VapidKeyResponse): string | null =>
  configured && vapidPublicKey ? vapidPublicKey : null;

export const shouldCleanupSubscription = (
  {
    loaded,
    active,
    subscribed,
    local,
    failed,
    permission,
    permissionObserved,
    removing,
  }: SubscriptionCleanupState,
  change: unknown
): boolean =>
  loaded &&
  (!active ||
    permission === "denied" ||
    change === "denied" ||
    change === "default" ||
    (permissionObserved && permission === "default")) &&
  (subscribed || local || failed) &&
  !removing;

export const shouldCheckCancelledRestoration = (
  { registration, active, tutor, manual }: CancelledRestorationState,
  { params }: { params: SubscribePushParams }
): boolean =>
  params.controller?.signal.aborted === true &&
  registration === params.registration &&
  !active &&
  tutor &&
  !manual;

export const autoSubscribeTutorDevice = async ({
  controller,
  ...params
}: AutoSubscribePushParams) => {
  const sessionSignal = getTabRequestSignal();
  const token = getTutorToken();
  const owner = readTutorTokenOwner(token);
  const ensureActive = () => {
    sessionSignal.throwIfAborted();
    const currentToken = getTutorToken();
    if (currentToken !== token && (owner === null || readTutorTokenOwner(currentToken) !== owner)) {
      controller.abort();
    }
    controller.signal.throwIfAborted();
    return currentToken;
  };
  const sendSubscription = async (subscription: SubscribeRequest) => {
    const requestToken = ensureActive();
    try {
      return await notificationsApi.subscribe(subscription, {
        signal: controller.signal,
        token: requestToken,
      });
    } catch (error) {
      const renewedToken = ensureActive();
      if (!isAxiosError(error) || error.response?.status !== 401 || renewedToken === requestToken) {
        throw error;
      }
      return notificationsApi.subscribe(subscription, {
        signal: controller.signal,
        token: renewedToken,
      });
    }
  };
  try {
    await subscribeTutorDevice(params, sendSubscription, ensureActive);
  } finally {
    ensureActive();
  }
};
