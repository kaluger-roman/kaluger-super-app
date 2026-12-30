import { attach, sample } from "effector";

import { hasSubscribeParams } from "./notifications.helpers";
import * as notificationsModel from "./notifications.model";
import type { ReminderSettings, SubscribePushParams } from "./notifications.types";

// FR-021: the switch shows whether calls reach this device ($isCallNotificationsOn). The device stays
// subscribed while any category is on; turning calls on for an unsubscribed device asks the
// system on that click. After a refusal the browser does not ask again: the switch is locked and
// the settings explain how to allow notifications (as the student's switch, US4-AS3).
const subscribeForCallsFx = attach({ effect: notificationsModel.subscribePushFx });

const callsToggle = sample({
  clock: notificationsModel.callNotificationsToggled,
  source: {
    isOn: notificationsModel.$isCallNotificationsOn,
    subscribed: notificationsModel.$isPushSubscribed,
    canSubscribe: notificationsModel.$canSubscribePush,
    denied: notificationsModel.$isPushPermissionDenied,
  },
  filter: ({ denied }) => !denied,
});

const turningOn = sample({ clock: callsToggle, filter: ({ isOn }) => !isOn });
const turningOff = sample({ clock: callsToggle, filter: ({ isOn }) => isOn });

const subscribingDevice = sample({
  clock: turningOn,
  filter: ({ subscribed, canSubscribe }) => canSubscribe && !subscribed,
});

sample({
  clock: subscribingDevice,
  source: notificationsModel.$subscribeParams,
  filter: hasSubscribeParams,
  fn: (params): SubscribePushParams => ({ ...params }),
  target: subscribeForCallsFx,
});

sample({
  clock: subscribeForCallsFx.done,
  source: {
    enabled: notificationsModel.$callNotificationsEnabled,
    current: notificationsModel.$activeSubscribe,
  },
  filter: ({ enabled, current }, { params }) => !enabled && current === params,
  fn: (): Partial<ReminderSettings> => ({ callNotificationsEnabled: true }),
  target: notificationsModel.settingsUpdated,
});

sample({
  clock: turningOn,
  filter: ({ subscribed, canSubscribe }) => subscribed || !canSubscribe,
  fn: (): Partial<ReminderSettings> => ({ callNotificationsEnabled: true }),
  target: notificationsModel.settingsUpdated,
});

sample({
  clock: turningOff,
  fn: (): Partial<ReminderSettings> => ({ callNotificationsEnabled: false }),
  target: notificationsModel.settingsUpdated,
});
