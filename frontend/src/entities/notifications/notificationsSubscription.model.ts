import { isAxiosError } from "axios";
import { createEffect, createStore, sample } from "effector";

import { userModel } from "@entities/user";
import { getTutorToken, notificationsApi } from "@shared";
import type { SubscribeRequest } from "@shared";

import { DEFAULT_REMINDER_SETTINGS } from "./notifications.constants";
import {
  readTutorTokenOwner,
  shouldAutoSubscribe,
  shouldSyncSubscription,
  subscribeTutorDevice,
} from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { AutoSubscribePushParams, SubscribePushParams } from "./notifications.types";

export const $autoSubscribeAttempted = createStore(false);
// The defaults in $reminderSettings are not this tutor's choice.
const $areSettingsLoaded = createStore(false);
const $isSubscriptionSynced = createStore(false);
const $autoSubscribeController = createStore<AbortController | null>(null);

// Keep this independent of the blocking effect used by the settings switches.
export const autoSubscribePushFx = createEffect(
  async ({ controller, ...params }: AutoSubscribePushParams) => {
    const token = getTutorToken();
    const owner = readTutorTokenOwner(token);
    const ensureActive = () => {
      const currentToken = getTutorToken();
      if (
        currentToken !== token &&
        (owner === null || readTutorTokenOwner(currentToken) !== owner)
      ) {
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
        if (
          !isAxiosError(error) ||
          error.response?.status !== 401 ||
          renewedToken === requestToken
        ) {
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
  }
);

const cancelAutoSubscribeFx = createEffect((controller: AbortController) => controller.abort());

const tutorSessionEnded = [userModel.logoutUser, userModel.tutorSessionCleared];

sample({
  clock: notificationsModel.loadSettingsFx.done,
  fn: () => true,
  target: $areSettingsLoaded,
});

const subscriptionPrerequisitesChanged = [
  notificationsModel.loadSettingsFx.doneData,
  notificationsModel.loadVapidKeyFx.doneData,
  notificationsModel.checkPushSubscriptionFx.doneData,
];

sample({
  clock: subscriptionPrerequisitesChanged,
  source: {
    attempted: $autoSubscribeAttempted,
    pushSupported: notificationsModel.$isPushSupported,
    isTutorSession: userModel.$isAuthenticated,
    settingsLoaded: $areSettingsLoaded,
    settings: notificationsModel.$reminderSettings,
    subscribed: notificationsModel.$isPushSubscribed,
    permission: notificationsModel.$pushPermission,
    vapidKey: notificationsModel.$vapidKey,
    reg: notificationsModel.$serviceWorkerRegistration,
  },
  filter: shouldAutoSubscribe,
  fn: ({ vapidKey, reg }): AutoSubscribePushParams => ({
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
    ...tutorSessionEnded,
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

sample({
  clock: subscriptionPrerequisitesChanged,
  source: {
    synced: $isSubscriptionSynced,
    pushSupported: notificationsModel.$isPushSupported,
    isTutorSession: userModel.$isAuthenticated,
    settingsLoaded: $areSettingsLoaded,
    settings: notificationsModel.$reminderSettings,
    subscribed: notificationsModel.$isPushSubscribed,
    permission: notificationsModel.$pushPermission,
    vapidKey: notificationsModel.$vapidKey,
    reg: notificationsModel.$serviceWorkerRegistration,
  },
  filter: shouldSyncSubscription,
  fn: ({ vapidKey, reg }): SubscribePushParams => ({ vapidKey, registration: reg }),
  target: notificationsModel.syncSubscriptionFx,
});

sample({
  clock: [notificationsModel.syncSubscriptionFx, notificationsModel.pushSubscriptionSucceeded],
  fn: () => true,
  target: $isSubscriptionSynced,
});

sample({
  clock: notificationsModel.syncSubscriptionFx.doneData,
  target: notificationsModel.$isPushSubscribed,
});

// Not bound to this tutor for sure: the switch offers to subscribe again.
sample({
  clock: notificationsModel.syncSubscriptionFx.fail,
  fn: () => false,
  target: notificationsModel.$isPushSubscribed,
});

sample({
  clock: tutorSessionEnded,
  fn: () => false,
  target: [
    $autoSubscribeAttempted,
    $areSettingsLoaded,
    $isSubscriptionSynced,
    notificationsModel.$isPushSubscribed,
  ],
});

sample({
  clock: tutorSessionEnded,
  fn: () => DEFAULT_REMINDER_SETTINGS,
  target: notificationsModel.$reminderSettings,
});
