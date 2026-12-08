export const ADMIN_TAB = {
  overview: 0,
  backups: 1,
  alerts: 2,
  settings: 3,
} as const;

export const BACKUP_FILES_PAGE_SIZE = 10;
export const BACKUP_SETTING_LIMITS = {
  intervalHours: { min: 1, max: 168 },
  maxStorageMb: { min: 10, max: 10000 },
} as const;
export const OVERVIEW_REFRESH_INTERVAL_MS = 60_000;
