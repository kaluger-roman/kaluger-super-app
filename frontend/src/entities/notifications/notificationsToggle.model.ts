import { attach, sample, createStore } from "effector";

import { userModel } from "@entities/user";
import { showNotification } from "@shared";

import {
  hasSubscribeParams,
  shouldCleanupSubscription,
  toggleInterval,
} from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { ReminderSettings, SubscribePushParams } from "./notifications.types";

const $permissionObserved = createStore(false).reset(notificationsModel.sessionEnded);
const $activeRemoval = createStore<ServiceWorkerRegistration | null>(null).reset(
  notificationsModel.sessionEnded,
  notificationsModel.automaticPushSubscriptionCancelled,
  notificationsModel.pushSubscriptionSucceeded
);

const subscribeForRemindersFx = attach({ effect: notificationsModel.subscribePushFx });
const refreshPermissionForKeptFx = attach({ effect: notificationsModel.readPushPermissionFx });

// Interval toggle → compute new intervals and update
sample({
  clock: notificationsModel.intervalToggled,
  source: notificationsModel.$reminderSettings,
  fn: toggleInterval,
  target: notificationsModel.settingsUpdated,
});

// Mute toggle → flip and update
sample({
  clock: notificationsModel.muteToggled,
  source: notificationsModel.$reminderSettings,
  fn: (settings) => ({ muteWhenInLesson: !settings.muteWhenInLesson }),
  target: notificationsModel.settingsUpdated,
});

const enableRequested = sample({
  clock: notificationsModel.remindersToggled,
  source: {
    settings: notificationsModel.$reminderSettings,
    subscribed: notificationsModel.$isPushSubscribed,
  },
  filter: ({ settings, subscribed }) => !settings.enabled && !subscribed,
});
sample({
  clock: enableRequested,
  source: notificationsModel.$subscribeParams,
  filter: hasSubscribeParams,
  fn: (params): SubscribePushParams => ({ ...params }),
  target: subscribeForRemindersFx,
});

// Subscribe succeeded via manual toggle → enable on server
sample({
  clock: subscribeForRemindersFx.done,
  source: notificationsModel.$activeSubscribe,
  filter: (current, { params }) => current === params,
  fn: () => ({ enabled: true }) as Partial<ReminderSettings>,
  target: notificationsModel.settingsUpdated,
});

// Enabling + already subscribed → enable directly
sample({
  clock: notificationsModel.remindersToggled,
  source: {
    settings: notificationsModel.$reminderSettings,
    subscribed: notificationsModel.$isPushSubscribed,
    canSub: notificationsModel.$canSubscribePush,
  },
  filter: ({ settings, subscribed, canSub }) => !settings.enabled && subscribed && canSub,
  fn: () => ({ enabled: true }) as Partial<ReminderSettings>,
  target: notificationsModel.settingsUpdated,
});

sample({
  clock: notificationsModel.remindersToggled,
  source: notificationsModel.$reminderSettings,
  filter: ({ enabled }) => enabled,
  fn: (): Partial<ReminderSettings> => ({ enabled: false }),
  target: notificationsModel.settingsUpdated,
});

sample({
  clock: [
    notificationsModel.readPushPermissionFx.doneData,
    notificationsModel.pushSubscriptionSucceeded,
  ],
  fn: () => true,
  target: $permissionObserved,
});

const cleanupRequested = sample({
  clock: [
    notificationsModel.settingsSaved,
    notificationsModel.settingsLoaded,
    notificationsModel.checkPushSubscriptionFx.doneData,
    notificationsModel.readPushPermissionFx.doneData,
  ],
  source: {
    loaded: notificationsModel.$areSettingsLoaded,
    active: notificationsModel.$hasActiveCategory,
    subscribed: notificationsModel.$isPushSubscribed,
    local: notificationsModel.$hasLocalSubscription,
    permission: notificationsModel.$pushPermission,
    permissionObserved: $permissionObserved,
    failed: notificationsModel.$unsubscribeFailed,
    removing: notificationsModel.unsubscribePushFx.pending,
  },
  filter: shouldCleanupSubscription,
});
sample({
  clock: cleanupRequested,
  source: notificationsModel.$serviceWorkerRegistration,
  filter: (registration): registration is ServiceWorkerRegistration => registration !== null,
  target: notificationsModel.unsubscribePushFx,
});

sample({ clock: notificationsModel.unsubscribePushFx, target: $activeRemoval });
const removed = sample({
  clock: notificationsModel.unsubscribePushFx.finally,
  source: $activeRemoval,
  filter: (current, { params }) => current === params,
  fn: (_, response) =>
    response.status === "fail"
      ? ("failed" as const)
      : response.result === false
        ? ("kept" as const)
        : ("removed" as const),
});

sample({
  clock: removed,
  filter: (outcome) => outcome !== "kept",
  fn: () => false,
  target: notificationsModel.$isPushSubscribed,
});
sample({
  clock: removed,
  filter: (outcome) => outcome === "removed",
  fn: () => false,
  target: notificationsModel.$hasLocalSubscription,
});
sample({
  clock: removed,
  filter: (outcome) => outcome === "removed",
  fn: () => undefined,
  target: notificationsModel.pushSubscriptionRemoved,
});
// Another tab may have enabled a category while this device was being removed.
sample({
  clock: removed,
  source: { tutor: userModel.$isAuthenticated, permission: notificationsModel.$pushPermission },
  filter: ({ tutor, permission }, outcome) =>
    outcome === "removed" && tutor && permission === "granted",
  fn: () => undefined,
  target: notificationsModel.loadSettings,
});
sample({
  clock: removed,
  filter: (outcome) => outcome === "kept",
  fn: () => undefined,
  target: refreshPermissionForKeptFx,
});
sample({
  clock: refreshPermissionForKeptFx.done,
  fn: () => undefined,
  target: notificationsModel.loadSettings,
});
sample({
  clock: removed,
  fn: (outcome) => outcome === "failed",
  target: notificationsModel.$unsubscribeFailed,
});
notificationsModel.$unsubscribeFailed.reset(
  notificationsModel.sessionEnded,
  notificationsModel.pushSubscriptionSucceeded
);
sample({
  clock: removed,
  filter: (outcome) => outcome === "failed",
  fn: () => ({
    message: "Не удалось отписаться от уведомлений",
    type: "error" as const,
  }),
  target: showNotification,
});
