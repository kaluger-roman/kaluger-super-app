import { attach, combine, createStore, createEvent, createEffect, sample } from "effector";

import { notificationsApi, showNotification } from "@shared";

import { DEFAULT_REMINDER_SETTINGS } from "./notifications.constants";
import {
  hasPushSubscriptionApis,
  isWebPushSupported,
  readPushPermission,
  removeDevice,
  subscribeTutorDevice,
  syncDevice,
  toVapidKey,
} from "./notifications.helpers";
import type {
  ReminderSettings,
  PushPermissionState,
  SubscribePushParams,
} from "./notifications.types";

// Stores
export const $vapidKey = createStore<string | null>(null);
export const $pushPermission = createStore<PushPermissionState>(readPushPermission());
export const $isPushPermissionDenied = $pushPermission.map((permission) => permission === "denied");
export const $hasPushSubscriptionApis = createStore(hasPushSubscriptionApis());
export const $isPushSupported = createStore(isWebPushSupported());
export const $isPushSubscribed = createStore(false);
export const $reminderSettings = createStore<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
export const $callNotificationsEnabled = $reminderSettings.map(
  ({ callNotificationsEnabled }) => callNotificationsEnabled
);
export const $serviceWorkerRegistration = createStore<ServiceWorkerRegistration | null>(null);
export const $canSubscribePush = combine(
  $isPushSupported,
  $vapidKey,
  $serviceWorkerRegistration,
  (supported, key, reg) => supported && key !== null && reg !== null
);
// Whether calls reach this device (FR-021). A device that cannot hold a subscription shows the
// account setting, which still decides the delivery to the tutor's other devices.
export const $isCallNotificationsOn = combine(
  $callNotificationsEnabled,
  $isPushSubscribed,
  $canSubscribePush,
  (enabled, subscribed, canSubscribe) => enabled && (subscribed || !canSubscribe)
);

// Events
export const loadSettings = createEvent();
export const settingsUpdated = createEvent<Partial<ReminderSettings>>();
export const serviceWorkerRegistered = createEvent<ServiceWorkerRegistration | null>();
export const remindersToggled = createEvent();
export const intervalToggled = createEvent<number>();
export const muteToggled = createEvent();
export const callNotificationsToggled = createEvent();
export const pushSubscriptionSucceeded = createEvent();
export const pushSubscriptionFailed = createEvent();
export const automaticPushSubscriptionCancelled = createEvent();

// Effects
export const loadVapidKeyFx = createEffect(async () =>
  toVapidKey(await notificationsApi.getVapidKey())
);

export const subscribePushFx = createEffect((params: SubscribePushParams) =>
  subscribeTutorDevice(params)
);

// The permission changes without an event the app listens to (a refusal in the system dialog, the
// browser or phone settings): it is read again after a failed subscribe and when the app comes back.
export const readPushPermissionFx = createEffect(readPushPermission);
const readPushPermissionAfterFailureFx = attach({ effect: readPushPermissionFx });

export const unsubscribePushFx = createEffect((registration: ServiceWorkerRegistration) =>
  removeDevice(registration, notificationsApi.unsubscribe)
);

export const syncSubscriptionFx = createEffect((params: SubscribePushParams): Promise<boolean> =>
  syncDevice(params, notificationsApi.subscribe)
);

export const loadSettingsFx = createEffect(async () => {
  return await notificationsApi.getSettings();
});

export const updateSettingsFx = createEffect(async (data: Partial<ReminderSettings>) => {
  return await notificationsApi.updateSettings(data);
});

export const checkPushSubscriptionFx = createEffect(
  async (registration: ServiceWorkerRegistration) => {
    const subscription = await registration.pushManager.getSubscription();
    return subscription !== null;
  }
);

export const $isSettingsLoading = loadSettingsFx.pending;

// Samples
sample({
  clock: serviceWorkerRegistered,
  target: $serviceWorkerRegistration,
});

// Check real push subscription state when SW is registered
sample({
  clock: sample({
    clock: serviceWorkerRegistered,
    filter: (reg): reg is ServiceWorkerRegistration => reg !== null,
  }),
  filter: $isPushSupported,
  target: checkPushSubscriptionFx,
});

sample({
  clock: checkPushSubscriptionFx.doneData,
  target: $isPushSubscribed,
});

sample({
  clock: loadVapidKeyFx.doneData,
  target: $vapidKey,
});

sample({
  clock: subscribePushFx.done,
  target: pushSubscriptionSucceeded,
});

sample({
  clock: subscribePushFx.fail,
  target: pushSubscriptionFailed,
});

sample({
  clock: pushSubscriptionSucceeded,
  fn: () => true,
  target: $isPushSubscribed,
});

sample({
  clock: pushSubscriptionSucceeded,
  fn: (): PushPermissionState => "granted",
  target: $pushPermission,
});

sample({
  clock: pushSubscriptionFailed,
  target: readPushPermissionAfterFailureFx,
});

sample({
  clock: readPushPermissionFx.doneData,
  target: $pushPermission,
});

sample({
  clock: unsubscribePushFx.done,
  fn: () => false,
  target: $isPushSubscribed,
});

sample({
  clock: loadSettings,
  target: loadSettingsFx,
});

sample({
  clock: loadSettingsFx.doneData,
  target: $reminderSettings,
});

sample({
  clock: settingsUpdated,
  target: updateSettingsFx,
});

sample({
  clock: updateSettingsFx.doneData,
  target: $reminderSettings,
});

// Toast feedback on settings update
sample({
  clock: updateSettingsFx.doneData,
  fn: () => ({ message: "Настройки обновлены", type: "success" as const }),
  target: showNotification,
});

sample({
  clock: readPushPermissionAfterFailureFx.finally,
  fn: (settled) => ({
    message:
      settled.status === "done" && settled.result === "denied"
        ? "Уведомления запрещены в настройках браузера"
        : "Не удалось подписаться на уведомления",
    type: "error" as const,
  }),
  target: showNotification,
});
