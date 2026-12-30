import { combine, createEffect, createStore, sample } from "effector";

import * as newsDeviceModel from "./newsDevice.model";
import { shouldSyncSubscription } from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { SubscribePushParams } from "./notifications.types";
import * as restorationModel from "./notificationsSubscription.model";

const $syncRequest = createStore<SubscribePushParams | null>(null);
const $syncController = createStore<AbortController | null>(null);
const $isSynced = createStore(false);
const $alreadySyncing = combine(
  $isSynced,
  $syncRequest,
  (synced, request) => synced || request !== null
);

const cancelSyncFx = createEffect((controller: AbortController) => controller.abort());

const interrupted = sample({
  clock: [
    notificationsModel.sessionEnded,
    notificationsModel.$hasActiveCategory.updates.filter({ fn: (active) => !active }),
    notificationsModel.unsubscribePushFx,
    notificationsModel.subscribePushFx,
    notificationsModel.automaticPushSubscriptionCancelled,
    notificationsModel.serviceWorkerActivated,
    restorationModel.categoryDeviceRecheck,
    newsDeviceModel.refreshNewsBinding,
  ],
  fn: () => undefined,
});
const cancelled = sample({
  clock: interrupted,
  source: $syncController,
  filter: (controller): controller is AbortController => controller !== null,
});
sample({ clock: cancelled, target: cancelSyncFx });
$syncController.reset(cancelled);
$syncRequest.reset(interrupted);
$isSynced.reset(
  interrupted,
  notificationsModel.pushSubscriptionRemoved,
  notificationsModel.pushBindingMissing
);

sample({
  clock: newsDeviceModel.refreshNewsBinding,
  target: notificationsModel.checkPushSubscriptionFx,
});

sample({
  clock: restorationModel.subscriptionPrerequisitesChanged,
  source: { ...restorationModel.subscriptionState, synced: $alreadySyncing },
  filter: shouldSyncSubscription,
  fn: ({ vapidKey, reg }): SubscribePushParams => ({
    vapidKey,
    registration: reg,
    controller: new AbortController(),
  }),
  target: notificationsModel.syncSubscriptionFx,
});
sample({ clock: notificationsModel.syncSubscriptionFx, target: $syncRequest });
sample({
  clock: notificationsModel.syncSubscriptionFx,
  fn: ({ controller }) => controller ?? null,
  target: $syncController,
});
const settled = sample({
  clock: notificationsModel.syncSubscriptionFx.finally,
  source: $syncRequest,
  filter: (request, { params }) => request === params,
  fn: (_, response) => response.status === "done" && response.result,
});
$syncRequest.reset(settled);
$syncController.reset(settled);
sample({ clock: settled, target: [$isSynced, notificationsModel.$isPushSubscribed] });
sample({ clock: notificationsModel.pushSubscriptionSucceeded, fn: () => true, target: $isSynced });
