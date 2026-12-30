import { combine, createEffect, createStore, sample } from "effector";

import { userModel } from "@entities/user";

import {
  autoSubscribeTutorDevice,
  shouldAutoSubscribe,
  shouldCheckCancelledRestoration,
} from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { AutoSubscribePushParams } from "./notifications.types";
import * as notificationSettingsModel from "./notificationSettings.model";

export const $autoSubscribeAttempted = createStore(false);
const $hasSubscription = combine(
  notificationsModel.$isPushSubscribed,
  notificationsModel.$hasLocalSubscription,
  (confirmed, local) => confirmed || local
);
const $checkingConnected = createStore(false).reset(
  notificationsModel.sessionEnded,
  notificationsModel.pushSubscriptionSucceeded
);
const $autoSubscribeController = createStore<AbortController | null>(null);
// Keep this independent of the blocking effect used by the settings switches.
export const autoSubscribePushFx = createEffect(autoSubscribeTutorDevice);

const cancelAutoSubscribeFx = createEffect((controller: AbortController) => controller.abort());

sample({
  clock: notificationsModel.checkPushSubscriptionFx,
  source: notificationsModel.$isPushSubscribed,
  target: $checkingConnected,
});
sample({
  clock: notificationsModel.checkPushSubscriptionFx.doneData,
  source: $checkingConnected,
  filter: (wasConnected, exists) => wasConnected && !exists,
  fn: () => false,
  target: notificationsModel.$isPushSubscribed,
});

export const categoryDeviceRecheck = sample({
  clock: notificationSettingsModel.categoryEnabled,
  source: {
    registration: notificationsModel.$serviceWorkerRegistration,
    subscribed: notificationsModel.$isPushSubscribed,
    permission: notificationsModel.$pushPermission,
    supported: notificationsModel.$isPushSupported,
    tutor: userModel.$isAuthenticated,
  },
  filter: ({ registration, subscribed, permission, supported, tutor }) =>
    registration !== null && subscribed && permission === "granted" && supported && tutor,
  fn: ({ registration }) => registration,
}).filter({
  fn: (registration): registration is ServiceWorkerRegistration => registration !== null,
});

$autoSubscribeAttempted.reset(notificationsModel.pushSubscriptionRemoved, categoryDeviceRecheck);
sample({ clock: categoryDeviceRecheck, target: notificationsModel.checkPushSubscriptionFx });

export const subscriptionPrerequisitesChanged = [
  notificationsModel.settingsLoaded,
  notificationsModel.loadVapidKeyFx.doneData,
  notificationsModel.checkPushSubscriptionFx.doneData,
  notificationsModel.readPushPermissionFx.doneData.filter({
    fn: (permission) => permission === "granted",
  }),
];

export const subscriptionState = {
  pushSupported: notificationsModel.$isPushSupported,
  isTutorSession: userModel.$isAuthenticated,
  settingsLoaded: notificationsModel.$areSettingsLoaded,
  settings: notificationsModel.$reminderSettings,
  subscribed: $hasSubscription,
  permission: notificationsModel.$pushPermission,
  vapidKey: notificationsModel.$vapidKey,
  reg: notificationsModel.$serviceWorkerRegistration,
};
sample({
  clock: subscriptionPrerequisitesChanged,
  source: { ...subscriptionState, attempted: $autoSubscribeAttempted },
  filter: shouldAutoSubscribe,
  fn: ({ vapidKey, reg, settings }): AutoSubscribePushParams => ({
    mayPrompt: settings.enabled,
    vapidKey,
    registration: reg,
    controller: new AbortController(),
  }),
  target: autoSubscribePushFx,
});

sample({
  clock: [
    autoSubscribePushFx,
    notificationsModel.subscribePushFx,
    notificationsModel.automaticPushSubscriptionCancelled,
  ],
  fn: () => true,
  target: $autoSubscribeAttempted,
});

sample({
  clock: autoSubscribePushFx,
  fn: ({ controller }) => controller,
  target: $autoSubscribeController,
});

const autoSubscribeCancelled = sample({
  clock: [
    notificationsModel.sessionEnded,
    notificationsModel.$hasActiveCategory.updates.filter({ fn: (enabled) => !enabled }),
    notificationsModel.subscribePushFx,
    notificationsModel.automaticPushSubscriptionCancelled,
    notificationsModel.unsubscribePushFx,
  ],
  source: $autoSubscribeController,
  filter: (controller): controller is AbortController => controller !== null,
});

sample({ clock: autoSubscribeCancelled, target: cancelAutoSubscribeFx });
sample({ clock: autoSubscribeCancelled, fn: () => null, target: $autoSubscribeController });

const autoSubscribeSettled = sample({
  clock: autoSubscribePushFx.finally,
  source: $autoSubscribeController,
  filter: (controller, { params }) => controller === params.controller,
  fn: (_, result) => result,
});

sample({ clock: autoSubscribeSettled, fn: () => null, target: $autoSubscribeController });

sample({
  clock: autoSubscribeSettled,
  filter: ({ params, status }) => !params.controller.signal.aborted && status === "done",
  target: notificationsModel.pushSubscriptionSucceeded,
});

sample({
  clock: autoSubscribeSettled,
  filter: ({ params, status }) => !params.controller.signal.aborted && status === "fail",
  target: notificationsModel.pushSubscriptionFailed,
});

// Native PushManager.subscribe cannot be aborted; inspect the device again after a cancelled
// restoration so the last-disabled-category cleanup can remove a late-created subscription.
sample({
  clock: [autoSubscribePushFx.finally, notificationsModel.syncSubscriptionFx.finally],
  source: {
    registration: notificationsModel.$serviceWorkerRegistration,
    active: notificationsModel.$hasActiveCategory,
    tutor: userModel.$isAuthenticated,
    manual: notificationsModel.subscribePushFx.pending,
  },
  filter: shouldCheckCancelledRestoration,
  fn: (_, { params }) => params.registration,
  target: notificationsModel.checkPushSubscriptionFx,
});

sample({
  clock: notificationsModel.sessionEnded,
  fn: () => false,
  target: [
    $autoSubscribeAttempted,
    notificationsModel.$isPushSubscribed,
    notificationsModel.$hasLocalSubscription,
  ],
});
