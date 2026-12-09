import { ThemeProvider } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { describe, it, expect, vi } from "vitest";

import { adminDataModel, backupStatusModel } from "@features/admin";
import type { BackupFileData, BackupSettingsData } from "@shared";
import { theme } from "@shared";

import { BackupSection } from "../BackupSection";

const LIMIT_TEXT = "Лимит превышен: бэкапы младше 30 дней не удаляются. Увеличьте лимит.";
const PAGINATION_LABEL = "Страницы списка бэкапов";
const BACKUP_SETTINGS: BackupSettingsData = {
  enabled: true,
  intervalHours: 6,
  maxStorageMb: 10,
  lastBackupAt: null,
};
const BACKUP_FILE: BackupFileData = {
  name: "backup-2026-10-16T14-00-00-058Z.sql.gz",
  sizeMb: 14.4,
  createdAt: "2026-10-16T14:00:01Z",
};

const makeBackupFiles = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    ...BACKUP_FILE,
    name: `backup-${String(count - index).padStart(2, "0")}.sql.gz`,
    sizeMb: 0.5,
  }));

const renderSection = (storageLimitExceeded: boolean, files = [BACKUP_FILE]) => {
  const updateSettings = vi.fn(async (changes: Partial<BackupSettingsData>) => ({
    ...BACKUP_SETTINGS,
    ...changes,
  }));
  const scope = fork({
    values: [
      [adminDataModel.$backupSettings, BACKUP_SETTINGS],
      [adminDataModel.$intervalHours, String(BACKUP_SETTINGS.intervalHours)],
      [adminDataModel.$maxStorageMb, String(BACKUP_SETTINGS.maxStorageMb)],
      [adminDataModel.$backupFiles, files],
      [adminDataModel.$totalSizeMb, files.reduce((total, file) => total + file.sizeMb, 0)],
      [backupStatusModel.$storageLimitExceeded, storageLimitExceeded],
    ],
    handlers: [[adminDataModel.updateBackupSettingsFx, updateSettings]],
  });

  render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>
        <BackupSection />
      </ThemeProvider>
    </EffectorProvider>
  );

  return { updateSettings };
};

describe("BackupSection", () => {
  it("should explain each invalid setting and save only after both are corrected", async () => {
    const user = userEvent.setup();
    const { updateSettings } = renderSection(false);
    const interval = screen.getByRole("spinbutton", { name: "Интервал (часы)" });
    const size = screen.getByRole("spinbutton", { name: "Макс. размер (МБ)" });
    const save = screen.getByRole("button", { name: "Сохранить" });

    await user.clear(interval);
    await user.type(interval, "200");
    await user.clear(size);
    await user.type(size, "2");
    await user.click(save);

    expect(updateSettings).not.toHaveBeenCalled();
    expect(interval).toHaveAccessibleDescription("Введите целое число от 1 до 168");
    expect(size).toHaveAccessibleDescription("Введите целое число от 10 до 10000");

    await user.clear(size);
    await user.type(size, "10000");
    await user.click(save);

    expect(updateSettings).not.toHaveBeenCalled();
    expect(size).toBeValid();
    expect(interval).toBeInvalid();

    await user.clear(interval);
    await user.type(interval, "168");
    await user.click(save);

    expect(interval).toBeValid();
    expect(updateSettings).toHaveBeenCalledExactlyOnceWith({
      intervalHours: 168,
      maxStorageMb: 10000,
    });
  });

  it("should explain that backups younger than the retention floor are kept", () => {
    renderSection(false);

    expect(
      screen.getByText("Бэкапы младше 30 дней не удаляются независимо от лимита размера")
    ).toBeInTheDocument();
  });

  it("should not show the limit warning while the limit holds", () => {
    renderSection(false);

    expect(screen.queryByText(LIMIT_TEXT)).not.toBeInTheDocument();
  });

  it("should show the limit warning under the retention hint, before the file list", () => {
    renderSection(true);

    const hint = screen.getByText(
      "Бэкапы младше 30 дней не удаляются независимо от лимита размера"
    );
    const warning = screen.getByText(LIMIT_TEXT);
    const filesHeading = screen.getByText("Файлы бэкапов");

    expect(hint.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      warning.compareDocumentPosition(filesHeading) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("should hide the page controls for an empty list", () => {
    renderSection(false, []);

    expect(screen.getByText("Нет бэкапов")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: PAGINATION_LABEL })).not.toBeInTheDocument();
  });

  it("should show all ten files without page controls when they fit on one page", () => {
    renderSection(false, makeBackupFiles(10));

    expect(screen.getAllByText(/\.sql\.gz$/)).toHaveLength(10);
    expect(screen.queryByRole("navigation", { name: PAGINATION_LABEL })).not.toBeInTheDocument();
  });

  it("should show ten files per page in order and keep the total size when navigating", async () => {
    const user = userEvent.setup();
    const files = makeBackupFiles(11);
    renderSection(false, files);
    const navigation = within(screen.getByRole("navigation", { name: PAGINATION_LABEL }));
    const previous = navigation.getByRole("button", { name: "Перейти на предыдущую страницу" });
    const next = navigation.getByRole("button", { name: "Перейти на следующую страницу" });

    expect(previous).toBeDisabled();
    expect(screen.getAllByText(/\.sql\.gz$/).map((file) => file.textContent)).toEqual(
      files.slice(0, 10).map((file) => file.name)
    );
    expect(screen.getByText("Всего: 5.5 МБ / 10 МБ")).toBeInTheDocument();

    await user.click(next);

    expect(next).toBeDisabled();
    expect(screen.getAllByText(/\.sql\.gz$/).map((file) => file.textContent)).toEqual([
      files[10].name,
    ]);
    expect(screen.getByText("Всего: 5.5 МБ / 10 МБ")).toBeInTheDocument();

    await user.click(previous);

    expect(previous).toBeDisabled();
    expect(screen.getAllByText(/\.sql\.gz$/)).toHaveLength(10);
  });
});
