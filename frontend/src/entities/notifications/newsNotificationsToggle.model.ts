import { sample } from "effector";

import { hasSubscribeParams } from "./notifications.helpers";
import * as model from "./notifications.model";
import type { ReminderSettings, SubscribePushParams } from "./notifications.types";

sample({
  clock: model.newsNotificationsToggled,
  source: { news: model.$newsNotificationsEnabled, changing: model.$isChanging },
  filter: ({ changing }) => !changing,
  fn: ({ news }): Partial<ReminderSettings> => ({ newsNotificationsEnabled: !news }),
  target: model.settingsUpdated,
});

const connectionRequested = sample({
  clock: [model.connectDevice.map(() => true), model.newsEnabled.map(() => false)],
  source: {
    active: model.$hasActiveCategory,
    permission: model.$pushPermission,
    subscribed: model.$isPushSubscribed,
    changing: model.$isChanging,
  },
  filter: ({ active, permission, subscribed, changing }, mayPrompt) =>
    (mayPrompt ? active && permission !== "denied" : permission === "granted") &&
    !subscribed &&
    !changing,
  fn: (_, mayPrompt) => mayPrompt,
});

sample({
  clock: connectionRequested,
  source: model.$subscribeParams,
  filter: hasSubscribeParams,
  fn: (params, mayPrompt): SubscribePushParams => ({ ...params, mayPrompt }),
  target: model.subscribePushFx,
});
