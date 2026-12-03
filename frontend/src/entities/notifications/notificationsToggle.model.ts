import { attach, sample, combine } from "effector";

import { showNotification } from "@shared";

import { toggleInterval } from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { ReminderSettings } from "./notifications.types";

const $needsSubscribeOnEnable = combine(
  notificationsModel.$isPushSubscribed,
  notificationsModel.$canSubscribePush,
  (subscribed, canSub) => !subscribed && canSub
);

const subscribeForRemindersFx = attach({ effect: notificationsModel.subscribePushFx });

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

// Enabling + needs subscribe → subscribe first
sample({
  clock: notificationsModel.remindersToggled,
  source: {
    settings: notificationsModel.$reminderSettings,
    needsSub: $needsSubscribeOnEnable,
    vapidKey: notificationsModel.$vapidKey,
    reg: notificationsModel.$serviceWorkerRegistration,
  },
  filter: ({ settings, needsSub }) => !settings.enabled && needsSub,
  fn: ({ vapidKey, reg }) => ({ vapidKey: vapidKey!, registration: reg! }),
  target: subscribeForRemindersFx,
});

// Subscribe succeeded via manual toggle → enable on server
sample({
  clock: subscribeForRemindersFx.done,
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

// Disabling the last of reminders and calls + subscribed → unsubscribe first (FR-021)
sample({
  clock: notificationsModel.remindersToggled,
  source: {
    settings: notificationsModel.$reminderSettings,
    subscribed: notificationsModel.$isPushSubscribed,
    reg: notificationsModel.$serviceWorkerRegistration,
  },
  filter: ({ settings, subscribed, reg }) =>
    settings.enabled && !settings.callNotificationsEnabled && subscribed && reg !== null,
  fn: ({ reg }) => reg!,
  target: notificationsModel.unsubscribePushFx,
});

// Unsubscribe succeeded → disable on server (only when browser actually
// unsubscribed; otherwise sever and client would desync — server thinks
// disabled, browser keeps active subscription). The device is unsubscribed
// only when both reminders and calls end up off.
sample({
  clock: notificationsModel.unsubscribePushFx.done,
  fn: (): Partial<ReminderSettings> => ({ enabled: false, callNotificationsEnabled: false }),
  target: notificationsModel.settingsUpdated,
});

// Unsubscribe failed → notify user; keep server state unchanged so the
// next attempt can complete the disable cleanly.
sample({
  clock: notificationsModel.unsubscribePushFx.fail,
  fn: () => ({
    message: "Не удалось отписаться от уведомлений",
    type: "error" as const,
  }),
  target: showNotification,
});

// Disabling + not subscribed, or calls still keep the device → disable directly
sample({
  clock: notificationsModel.remindersToggled,
  source: {
    settings: notificationsModel.$reminderSettings,
    subscribed: notificationsModel.$isPushSubscribed,
  },
  filter: ({ settings, subscribed }) =>
    settings.enabled && (!subscribed || settings.callNotificationsEnabled),
  fn: () => ({ enabled: false }) as Partial<ReminderSettings>,
  target: notificationsModel.settingsUpdated,
});
