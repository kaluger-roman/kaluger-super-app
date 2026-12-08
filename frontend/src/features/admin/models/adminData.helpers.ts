import { BACKUP_SETTING_LIMITS } from "./adminData.constants";
import type { BackupSettingsInput } from "./adminData.types";

export const getBackupSettingError = (
  value: string,
  { min, max }: { min: number; max: number }
) => {
  const numericValue = Number(value);
  return Number.isInteger(numericValue) && numericValue >= min && numericValue <= max
    ? null
    : `Введите целое число от ${min} до ${max}`;
};

export const isBackupSettingsValid = ({
  intervalHours,
  maxStorageMb,
}: BackupSettingsInput): boolean =>
  getBackupSettingError(intervalHours, BACKUP_SETTING_LIMITS.intervalHours) === null &&
  getBackupSettingError(maxStorageMb, BACKUP_SETTING_LIMITS.maxStorageMb) === null;

export const prepareBackupSettings = ({ intervalHours, maxStorageMb }: BackupSettingsInput) => ({
  intervalHours: Number(intervalHours),
  maxStorageMb: Number(maxStorageMb),
});
