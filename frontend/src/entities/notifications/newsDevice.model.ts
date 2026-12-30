import { attach, createEffect, createEvent, createStore, sample } from "effector";

import { userModel } from "@entities/user";

import { confirmNewsDevice, hasNewsWorker } from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { DeviceCheck, NewsDeviceConfirmation } from "./notifications.types";

export const $hasCompatibleNewsWorker = createStore(false);
export const $isNewsDeviceReady = createStore(false);
const $pendingCheck = createStore<DeviceCheck | null>(null);
export const $isNewsDeviceChecking = $pendingCheck.map(Boolean);

export const checkNewsDevice = createEvent();
const $repairAttempted = createStore(false).reset(
  checkNewsDevice,
  notificationsModel.sessionEnded,
  notificationsModel.serviceWorkerRegistered,
  notificationsModel.serviceWorkerActivated
);
export const checkNewsDeviceFx = createEffect(({ registration }: DeviceCheck) =>
  confirmNewsDevice(registration)
);
export const checkNewsDeviceManualFx = attach({ effect: checkNewsDeviceFx });

const invalidated = [
  notificationsModel.sessionEnded,
  notificationsModel.serviceWorkerRegistered,
  notificationsModel.serviceWorkerActivated,
  notificationsModel.subscribePushFx,
  notificationsModel.syncSubscriptionFx,
  notificationsModel.unsubscribePushFx,
];
$isNewsDeviceReady.reset(...invalidated);
$pendingCheck.reset(...invalidated);
$hasCompatibleNewsWorker.reset(notificationsModel.sessionEnded);

sample({
  clock: [notificationsModel.serviceWorkerRegistered, notificationsModel.serviceWorkerActivated],
  source: notificationsModel.$serviceWorkerRegistration,
  fn: hasNewsWorker,
  target: $hasCompatibleNewsWorker,
});

const compatibleRegistration = sample({
  clock: [
    notificationsModel.pushSubscriptionSucceeded,
    notificationsModel.syncSubscriptionFx.doneData.filter({ fn: Boolean }),
    notificationsModel.serviceWorkerRegistered,
    notificationsModel.serviceWorkerActivated,
    notificationsModel.settingsLoaded,
  ],
  source: notificationsModel.$serviceWorkerRegistration,
  filter: (registration): registration is ServiceWorkerRegistration =>
    registration !== null && hasNewsWorker(registration),
});
const manualRegistration = sample({
  clock: checkNewsDevice,
  source: notificationsModel.$serviceWorkerRegistration,
  filter: (registration): registration is ServiceWorkerRegistration =>
    registration !== null && hasNewsWorker(registration),
});
sample({
  clock: compatibleRegistration,
  fn: (registration): DeviceCheck => ({ registration }),
  target: checkNewsDeviceFx,
});
sample({
  clock: manualRegistration,
  fn: (registration): DeviceCheck => ({ registration }),
  target: checkNewsDeviceManualFx,
});
sample({ clock: checkNewsDeviceFx, target: $pendingCheck });
const checked = sample({
  clock: checkNewsDeviceFx.finally,
  source: $pendingCheck,
  filter: (pending, { params }) => pending === params,
  fn: (_, outcome): NewsDeviceConfirmation =>
    outcome.status === "done" ? outcome.result : { ready: false, bound: null },
});
$pendingCheck.reset(checked);
sample({ clock: checked, fn: ({ ready }) => ready, target: $isNewsDeviceReady });
sample({
  clock: checked,
  filter: ({ bound }) => bound === false,
  fn: () => undefined,
  target: notificationsModel.pushBindingMissing,
});

// A confirmed endpoint can still carry protocol 0 after out-of-order requests. Re-send the
// current binding once for this worker, and allow another attempt on explicit verification.
export const refreshNewsBinding = sample({
  clock: checked,
  source: {
    registration: notificationsModel.$serviceWorkerRegistration,
    attempted: $repairAttempted,
    tutor: userModel.$isAuthenticated,
    active: notificationsModel.$hasActiveCategory,
    loaded: notificationsModel.$areSettingsLoaded,
    permission: notificationsModel.$pushPermission,
    supported: notificationsModel.$isPushSupported,
    vapidKey: notificationsModel.$vapidKey,
  },
  filter: (
    { registration, attempted, tutor, active, loaded, permission, supported, vapidKey },
    result
  ) =>
    !attempted &&
    tutor &&
    active &&
    loaded &&
    supported &&
    permission === "granted" &&
    !!vapidKey &&
    registration !== null &&
    hasNewsWorker(registration) &&
    result.bound === true &&
    !result.ready,
  fn: ({ registration }) => registration,
}).filter({
  fn: (registration): registration is ServiceWorkerRegistration => registration !== null,
});

sample({ clock: refreshNewsBinding, fn: () => true, target: $repairAttempted });
