import { combine, createStore, createEvent, createEffect, sample } from "effector";

import { adminApiMethods, notificationsModel } from "@shared";
import type { BackupSettingsFullResponse, BackupSettingsData, BackupFileData } from "@shared";

import * as adminAuthModel from "./adminAuth.model";
import { ADMIN_TAB, BACKUP_FILES_PAGE_SIZE, BACKUP_SETTING_LIMITS } from "./adminData.constants";
import {
  getBackupSettingError,
  isBackupSettingsValid,
  prepareBackupSettings,
} from "./adminData.helpers";
import * as adminOverviewModel from "./adminOverview.model";

export {
  $overview,
  AdminOverviewGate,
  AdminPageGate,
  getOverviewFx,
  overviewRequested,
} from "./adminOverview.model";

// Stores
export const $tabIndex = createStore<number>(ADMIN_TAB.overview);
export const $backupSettings = createStore<BackupSettingsData | null>(null);
export const $backupFiles = createStore<BackupFileData[]>([]);
export const $backupFilesPage = createStore(1);
export const $backupFilesPageCount = $backupFiles.map((files) =>
  Math.max(1, Math.ceil(files.length / BACKUP_FILES_PAGE_SIZE))
);
export const $visibleBackupFiles = combine($backupFiles, $backupFilesPage, (files, page) => {
  const start = (page - 1) * BACKUP_FILES_PAGE_SIZE;
  return files.slice(start, start + BACKUP_FILES_PAGE_SIZE);
});
export const $totalSizeMb = createStore<number>(0);
export const $intervalHours = createStore<string>("");
export const $maxStorageMb = createStore<string>("");
const $backupSettingsSubmitted = createStore(false);
export const $intervalHoursError = combine(
  $intervalHours,
  $backupSettingsSubmitted,
  (value, submitted) =>
    submitted ? getBackupSettingError(value, BACKUP_SETTING_LIMITS.intervalHours) : null
);
export const $maxStorageMbError = combine(
  $maxStorageMb,
  $backupSettingsSubmitted,
  (value, submitted) =>
    submitted ? getBackupSettingError(value, BACKUP_SETTING_LIMITS.maxStorageMb) : null
);

// Events
export const tabChanged = createEvent<number>();
export const backupSettingsRequested = createEvent();
export const backupToggled = createEvent();
export const backupSettingsSaved = createEvent();
export const backupCreated = createEvent();
export const backupFilesPageChanged = createEvent<number>();
export const intervalHoursChanged = createEvent<string>();
export const maxStorageMbChanged = createEvent<string>();

// Effects
export const getBackupSettingsFx = createEffect(async () => {
  return adminApiMethods.getBackupSettings();
});

export const updateBackupSettingsFx = createEffect(
  async (data: { enabled?: boolean; intervalHours?: number; maxStorageMb?: number }) => {
    return adminApiMethods.updateBackupSettings(data);
  }
);

export const createBackupFx = createEffect(async () => {
  return adminApiMethods.createBackup();
});

// Samples
sample({ clock: tabChanged, target: $tabIndex });

sample({
  clock: [
    adminOverviewModel.AdminPageGate.open,
    adminAuthModel.loginFx.done,
    backupSettingsRequested,
  ],
  source: adminAuthModel.$isAdminAuthenticated,
  filter: (isAuth) => isAuth,
  target: getBackupSettingsFx,
});

sample({
  clock: getBackupSettingsFx.doneData,
  fn: (data: BackupSettingsFullResponse) => data.settings,
  target: $backupSettings,
});

sample({
  clock: getBackupSettingsFx.doneData,
  fn: (data: BackupSettingsFullResponse) => data.files,
  target: $backupFiles,
});

sample({
  clock: backupFilesPageChanged,
  source: $backupFilesPageCount,
  filter: (pageCount, page) => Number.isInteger(page) && page >= 1 && page <= pageCount,
  fn: (_, page) => page,
  target: $backupFilesPage,
});

sample({
  clock: $backupFilesPageCount.updates,
  source: $backupFilesPage,
  filter: (page, pageCount) => page > pageCount,
  fn: (_, pageCount) => pageCount,
  target: $backupFilesPage,
});

sample({
  clock: [
    createBackupFx.done,
    adminOverviewModel.AdminPageGate.close,
    adminAuthModel.$adminToken.updates,
  ],
  fn: () => 1,
  target: $backupFilesPage,
});

sample({
  clock: getBackupSettingsFx.doneData,
  fn: (data: BackupSettingsFullResponse) => data.totalSizeMb,
  target: $totalSizeMb,
});

sample({ clock: intervalHoursChanged, target: $intervalHours });

sample({ clock: maxStorageMbChanged, target: $maxStorageMb });

sample({
  clock: getBackupSettingsFx.doneData,
  fn: (data: BackupSettingsFullResponse) => String(data.settings.intervalHours),
  target: $intervalHours,
});

sample({
  clock: getBackupSettingsFx.doneData,
  fn: (data: BackupSettingsFullResponse) => String(data.settings.maxStorageMb),
  target: $maxStorageMb,
});

sample({
  clock: backupToggled,
  source: $backupSettings,
  filter: Boolean,
  fn: (settings) => ({ enabled: !settings.enabled }),
  target: updateBackupSettingsFx,
});

sample({
  clock: backupSettingsSaved,
  fn: () => true,
  target: $backupSettingsSubmitted,
});

sample({
  clock: [
    getBackupSettingsFx.done,
    adminOverviewModel.AdminPageGate.close,
    adminAuthModel.$adminToken.updates,
  ],
  fn: () => false,
  target: $backupSettingsSubmitted,
});

sample({
  clock: backupSettingsSaved,
  source: { intervalHours: $intervalHours, maxStorageMb: $maxStorageMb },
  filter: isBackupSettingsValid,
  fn: prepareBackupSettings,
  target: updateBackupSettingsFx,
});

sample({
  clock: updateBackupSettingsFx.done,
  target: backupSettingsRequested,
});

sample({ clock: backupCreated, target: createBackupFx });

sample({
  clock: createBackupFx.done,
  target: backupSettingsRequested,
});

sample({
  clock: getBackupSettingsFx.failData,
  fn: () => "Ошибка загрузки настроек бэкапов",
  target: notificationsModel.showErrorEvent,
});

sample({
  clock: updateBackupSettingsFx.failData,
  fn: () => "Ошибка обновления настроек бэкапов",
  target: notificationsModel.showErrorEvent,
});

sample({
  clock: createBackupFx.failData,
  fn: () => "Ошибка создания бэкапа",
  target: notificationsModel.showErrorEvent,
});
