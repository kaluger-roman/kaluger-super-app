import { attach, createEvent, createStore, sample } from "effector";

import { showNotification } from "@shared";

import * as model from "./notifications.model";
import type { ReminderSettings } from "./notifications.types";

export const categoryEnabled = createEvent();

const $revision = createStore(0);
const $pendingSave = createStore<number | null>(null).reset(model.sessionEnded);
const loadFx = attach({
  effect: model.loadSettingsFx,
  mapParams: (_revision: number) => undefined,
});
export const manualLoadSettingsFx = attach({ effect: loadFx });
const saveFx = attach({
  effect: model.updateSettingsFx,
  mapParams: ({ patch }: { patch: Partial<ReminderSettings>; revision: number }) => patch,
});

sample({ clock: saveFx, fn: ({ revision }) => revision, target: $pendingSave });
sample({
  clock: saveFx.finally,
  source: $pendingSave,
  filter: (current, { params }) => current === params.revision,
  fn: () => null,
  target: $pendingSave,
});

sample({
  clock: [model.sessionEnded, model.automaticPushSubscriptionCancelled, loadFx, saveFx],
  source: $revision,
  fn: (previous) => previous + 1,
  target: $revision,
});

sample({
  clock: model.loadSettings,
  source: { revision: $revision, saving: $pendingSave },
  filter: ({ revision, saving }) => revision !== saving,
  fn: ({ revision }) => revision + 1,
  target: loadFx,
});

sample({
  clock: [model.reloadSettings, model.retryUnsubscribe],
  source: { revision: $revision, saving: $pendingSave },
  filter: ({ revision, saving }) => revision !== saving,
  fn: ({ revision }) => revision + 1,
  target: manualLoadSettingsFx,
});

sample({
  clock: model.settingsUpdated,
  source: { revision: $revision, saving: $pendingSave },
  filter: ({ revision, saving }) => revision !== saving,
  fn: ({ revision }, patch) => ({ patch, revision: revision + 1 }),
  target: saveFx,
});

sample({
  clock: loadFx.done,
  source: $revision,
  filter: (revision, { params }) => params === revision,
  fn: (_, { result }) => result,
  target: model.settingsLoaded,
});
sample({
  clock: loadFx.fail,
  source: $revision,
  filter: (revision, { params }) => params === revision,
  fn: () => true,
  target: model.$settingsLoadFailed,
});

const saved = sample({
  clock: saveFx.done,
  source: $revision,
  filter: (revision, { params }) => params.revision === revision,
  fn: (_, response) => response,
});

sample({ clock: saved, fn: ({ result }) => result, target: model.settingsSaved });
sample({
  clock: saved,
  filter: ({ params, result }) =>
    (params.patch.enabled === true && result.enabled) ||
    (params.patch.callNotificationsEnabled === true && result.callNotificationsEnabled) ||
    (params.patch.newsNotificationsEnabled === true && result.newsNotificationsEnabled),
  fn: () => undefined,
  target: categoryEnabled,
});
sample({
  clock: saved,
  filter: ({ params, result }) =>
    params.patch.newsNotificationsEnabled === true && result.newsNotificationsEnabled,
  fn: () => undefined,
  target: model.newsEnabled,
});

sample({
  clock: model.settingsSaved,
  fn: () => ({ message: "Настройки обновлены", type: "success" as const }),
  target: showNotification,
});
sample({
  clock: saveFx.fail,
  source: $revision,
  filter: (revision, { params }) => params.revision === revision,
  fn: () => ({ message: "Не удалось сохранить настройки уведомлений", type: "error" as const }),
  target: showNotification,
});
