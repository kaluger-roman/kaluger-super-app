import { fork, allSettled, scopeBind } from "effector";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { adminApiMethods, notificationsModel } from "@shared";
import type { AdminOverviewResponse, BackupSettingsFullResponse } from "@shared";

import { $adminToken, loginFx } from "../adminAuth.model";
import { OVERVIEW_REFRESH_INTERVAL_MS } from "../adminData.constants";
import {
  AdminOverviewGate,
  getOverviewFx,
  getBackupSettingsFx,
  updateBackupSettingsFx,
  createBackupFx,
  tabChanged,
  intervalHoursChanged,
  maxStorageMbChanged,
  backupSettingsSaved,
  backupCreated,
  backupFilesPageChanged,
  $tabIndex,
  $overview,
  $backupSettings,
  $backupFiles,
  $backupFilesPage,
  $visibleBackupFiles,
  $totalSizeMb,
  $intervalHours,
  $maxStorageMb,
} from "../adminData.model";

vi.mock("@shared", async () => {
  const actual = await vi.importActual("@shared");
  return {
    ...actual,
    adminApiMethods: {
      getOverview: vi.fn(),
      getBackupSettings: vi.fn(),
      updateBackupSettings: vi.fn(),
      createBackup: vi.fn(),
    },
  };
});

const mockBackupSettingsResponse: BackupSettingsFullResponse = {
  settings: {
    enabled: true,
    intervalHours: 6,
    maxStorageMb: 300,
    lastBackupAt: null,
  },
  files: [
    {
      name: "backup-2026-03-30.sql.gz",
      sizeMb: 1.5,
      createdAt: "2026-03-30T12:00:00Z",
    },
  ],
  totalSizeMb: 1.5,
  minRetentionDays: 30,
  storageLimitExceeded: false,
  offsite: { lastSyncAt: null, restoreCheck: null },
};

const TURN_STATUS_VALID_MS = OVERVIEW_REFRESH_INTERVAL_MS + 5_000;

const mockTurnOverview: AdminOverviewResponse = {
  usersCount: 5,
  studentsCount: 10,
  lessonsCount: 100,
  serverUptime: 3600,
  turnStatus: {
    collectedAt: "2026-12-06T12:00:00Z",
    validForMs: TURN_STATUS_VALID_MS,
    activeAllocations: 2,
    totalQuota: 16,
    maxBps: 1_048_576,
    bpsCapacity: 8_388_608,
    reservedAllocationCapacity: 8,
    rejectedAllocations486: 1,
  },
};

describe("features/admin/models/adminData.model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminApiMethods.getOverview).mockReset();
  });

  describe("tabChanged", () => {
    it("should update tab index", async () => {
      const scope = fork();

      await allSettled(tabChanged, { scope, params: 1 });

      expect(scope.getState($tabIndex)).toBe(1);
    });
  });

  describe("getOverviewFx", () => {
    it("should set overview data on success", async () => {
      const mockOverview = {
        usersCount: 5,
        studentsCount: 10,
        lessonsCount: 100,
        serverUptime: 3600,
      };
      vi.mocked(adminApiMethods.getOverview).mockResolvedValue(mockOverview);

      const scope = fork();
      await allSettled(getOverviewFx, { scope });

      expect(scope.getState($overview)).toEqual(mockOverview);
    });

    it("should show error notification on failure", async () => {
      vi.mocked(adminApiMethods.getOverview).mockRejectedValue(new Error("fail"));

      const scope = fork();
      await allSettled(getOverviewFx, { scope });

      expect(scope.getState(notificationsModel.$notification)).toMatchObject({
        message: "Ошибка загрузки обзора системы",
        type: "error",
      });
    });

    it("should discard a displayed TURN snapshot after a failed background refresh", async () => {
      vi.useFakeTimers();
      vi.mocked(adminApiMethods.getOverview).mockRejectedValue(new Error("offline"));

      const scope = fork({
        values: [
          [$adminToken, "test-admin-session"],
          [$overview, mockTurnOverview],
        ],
      });
      const open = scopeBind(AdminOverviewGate.open, { scope });
      const close = scopeBind(AdminOverviewGate.close, { scope });

      try {
        open({});
        await vi.advanceTimersByTimeAsync(0);
        expect(scope.getState($overview)).toEqual({ ...mockTurnOverview, turnStatus: null });
        expect(scope.getState(notificationsModel.$notification)).toBeNull();
      } finally {
        close({});
        vi.useRealTimers();
      }
    });

    it("should show an initial failure once and then recover with background requests", async () => {
      vi.useFakeTimers();
      vi.mocked(adminApiMethods.getOverview)
        .mockRejectedValueOnce(new Error("offline"))
        .mockRejectedValueOnce(new Error("request timed out"))
        .mockResolvedValue(mockTurnOverview);
      const scope = fork({ values: [[$adminToken, "test-admin-session"]] });
      const open = scopeBind(AdminOverviewGate.open, { scope });
      const close = scopeBind(AdminOverviewGate.close, { scope });

      try {
        open({});
        await vi.advanceTimersByTimeAsync(0);
        expect(scope.getState($overview)).toBeNull();
        expect(scope.getState(notificationsModel.$notification)).toMatchObject({
          message: "Ошибка загрузки обзора системы",
          type: "error",
        });
        const notification = scope.getState(notificationsModel.$notification);
        await vi.advanceTimersByTimeAsync(OVERVIEW_REFRESH_INTERVAL_MS);
        expect(scope.getState(notificationsModel.$notification)).toBe(notification);
        await vi.advanceTimersByTimeAsync(OVERVIEW_REFRESH_INTERVAL_MS);
        expect(scope.getState($overview)).toEqual(mockTurnOverview);
      } finally {
        close({});
        vi.useRealTimers();
      }
    });

    it("should expire a TURN snapshot even while a refresh is still pending", async () => {
      vi.useFakeTimers();
      vi.mocked(adminApiMethods.getOverview)
        .mockResolvedValueOnce(mockTurnOverview)
        .mockImplementation(() => new Promise<AdminOverviewResponse>(() => undefined));
      const scope = fork({ values: [[$adminToken, "test-admin-session"]] });
      const open = scopeBind(AdminOverviewGate.open, { scope });
      const close = scopeBind(AdminOverviewGate.close, { scope });

      try {
        open({});
        await vi.advanceTimersByTimeAsync(TURN_STATUS_VALID_MS - 1);
        expect(adminApiMethods.getOverview).toHaveBeenCalledTimes(2);
        expect(scope.getState($overview)?.turnStatus).toEqual(mockTurnOverview.turnStatus);
        await vi.advanceTimersByTimeAsync(1);
        expect(scope.getState($overview)).toEqual({ ...mockTurnOverview, turnStatus: null });
      } finally {
        close({});
        vi.useRealTimers();
      }
    });

    it("should load the new session's overview and ignore the old session's pending refresh", async () => {
      vi.useFakeTimers();
      const newOverview = { ...mockTurnOverview, usersCount: 12, turnStatus: null };
      let finishOldRefresh: (value: AdminOverviewResponse) => void = () => undefined;
      vi.mocked(adminApiMethods.getOverview)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishOldRefresh = resolve;
            })
        )
        .mockResolvedValue(newOverview);
      vi.mocked(adminApiMethods.getBackupSettings).mockResolvedValue(mockBackupSettingsResponse);
      const scope = fork({
        values: [
          [$adminToken, "old-session"],
          [$overview, mockTurnOverview],
        ],
        handlers: [[loginFx, async () => "new-session"]],
      });
      const open = scopeBind(AdminOverviewGate.open, { scope });
      const close = scopeBind(AdminOverviewGate.close, { scope });
      const signIn = scopeBind(loginFx, { scope });

      try {
        open({});
        await vi.advanceTimersByTimeAsync(0);
        expect(adminApiMethods.getOverview).toHaveBeenCalledTimes(1);
        void signIn({ email: "admin@example.test", password: "example" });
        await vi.advanceTimersByTimeAsync(0);
        expect(scope.getState($overview)).toEqual(newOverview);
        finishOldRefresh(mockTurnOverview);
        await vi.advanceTimersByTimeAsync(0);
        expect(scope.getState($overview)).toEqual(newOverview);
      } finally {
        close({});
        vi.useRealTimers();
      }
    });

    it("should refresh the overview on entry and while it stays open", async () => {
      vi.useFakeTimers();
      const scope = fork({ values: [[$adminToken, "test-admin-session"]] });
      const open = scopeBind(AdminOverviewGate.open, { scope });
      const close = scopeBind(AdminOverviewGate.close, { scope });
      vi.mocked(adminApiMethods.getOverview)
        .mockResolvedValueOnce(mockTurnOverview)
        .mockResolvedValue({ ...mockTurnOverview, turnStatus: null });

      try {
        open({});
        await vi.advanceTimersByTimeAsync(0);
        expect(scope.getState($overview)?.turnStatus).toEqual(mockTurnOverview.turnStatus);
        await vi.advanceTimersByTimeAsync(OVERVIEW_REFRESH_INTERVAL_MS);
        expect(scope.getState($overview)?.turnStatus).toBeNull();
        expect(adminApiMethods.getOverview).toHaveBeenCalledTimes(2);

        close({});
        await vi.advanceTimersByTimeAsync(OVERVIEW_REFRESH_INTERVAL_MS);
        expect(adminApiMethods.getOverview).toHaveBeenCalledTimes(2);
      } finally {
        close({});
        vi.useRealTimers();
      }
    });
  });

  describe("getBackupSettingsFx", () => {
    it("should populate backup stores on success", async () => {
      vi.mocked(adminApiMethods.getBackupSettings).mockResolvedValue(mockBackupSettingsResponse);

      const scope = fork();
      await allSettled(getBackupSettingsFx, { scope });

      expect(scope.getState($backupSettings)).toEqual(mockBackupSettingsResponse.settings);
      expect(scope.getState($backupFiles)).toEqual(mockBackupSettingsResponse.files);
      expect(scope.getState($totalSizeMb)).toBe(1.5);
      expect(scope.getState($intervalHours)).toBe("6");
      expect(scope.getState($maxStorageMb)).toBe("300");
    });

    it("should show error notification on failure", async () => {
      vi.mocked(adminApiMethods.getBackupSettings).mockRejectedValue(new Error("fail"));

      const scope = fork();
      await allSettled(getBackupSettingsFx, { scope });

      expect(scope.getState(notificationsModel.$notification)).toMatchObject({
        message: "Ошибка загрузки настроек бэкапов",
        type: "error",
      });
    });
  });

  describe("backup pagination", () => {
    const files = Array.from({ length: 21 }, (_, index) => ({
      ...mockBackupSettingsResponse.files[0],
      name: `backup-${21 - index}.sql.gz`,
    }));

    it("should move to the last available page when old files are removed", async () => {
      const remainingFiles = files.slice(0, 11);
      const getBackupSettings = vi
        .fn()
        .mockResolvedValueOnce({ ...mockBackupSettingsResponse, files })
        .mockResolvedValue({ ...mockBackupSettingsResponse, files: remainingFiles });
      const scope = fork({ handlers: [[getBackupSettingsFx, getBackupSettings]] });

      await allSettled(getBackupSettingsFx, { scope });
      await allSettled(backupFilesPageChanged, { scope, params: 3 });
      expect(scope.getState($visibleBackupFiles)).toEqual(files.slice(20));

      await allSettled(getBackupSettingsFx, { scope });

      expect(scope.getState($backupFilesPage)).toBe(2);
      expect(scope.getState($visibleBackupFiles)).toEqual(remainingFiles.slice(10));
    });

    it("should return to the first page with the new file after creating a backup", async () => {
      const latestFile = { ...files[0], name: "backup-22.sql.gz" };
      const scope = fork({
        values: [
          [$adminToken, "test-admin-session"],
          [$backupFiles, files],
        ],
        handlers: [
          [createBackupFx, async () => latestFile],
          [
            getBackupSettingsFx,
            async () => ({ ...mockBackupSettingsResponse, files: [latestFile, ...files] }),
          ],
        ],
      });

      await allSettled(backupFilesPageChanged, { scope, params: 2 });
      expect(scope.getState($visibleBackupFiles)).toEqual(files.slice(10, 20));

      await allSettled(backupCreated, { scope });

      expect(scope.getState($backupFilesPage)).toBe(1);
      expect(scope.getState($visibleBackupFiles)).toEqual([latestFile, ...files.slice(0, 9)]);
    });
  });

  describe("form fields", () => {
    it("should update intervalHours", async () => {
      const scope = fork();

      await allSettled(intervalHoursChanged, { scope, params: "12" });

      expect(scope.getState($intervalHours)).toBe("12");
    });

    it("should update maxStorageMb", async () => {
      const scope = fork();

      await allSettled(maxStorageMbChanged, { scope, params: "500" });

      expect(scope.getState($maxStorageMb)).toBe("500");
    });
  });

  describe("backupSettingsSaved", () => {
    it("should call updateBackupSettingsFx with valid data", async () => {
      vi.mocked(adminApiMethods.updateBackupSettings).mockResolvedValue({
        enabled: true,
        intervalHours: 12,
        maxStorageMb: 500,
        lastBackupAt: null,
      });
      vi.mocked(adminApiMethods.getBackupSettings).mockResolvedValue(mockBackupSettingsResponse);

      const scope = fork({
        values: [
          [$intervalHours, "12"],
          [$maxStorageMb, "500"],
        ],
      });

      await allSettled(backupSettingsSaved, { scope });

      expect(adminApiMethods.updateBackupSettings).toHaveBeenCalledWith({
        intervalHours: 12,
        maxStorageMb: 500,
      });
    });

    it("should not call updateBackupSettingsFx with invalid data", async () => {
      const scope = fork({
        values: [
          [$intervalHours, "0"],
          [$maxStorageMb, "5"],
        ],
      });

      await allSettled(backupSettingsSaved, { scope });

      expect(adminApiMethods.updateBackupSettings).not.toHaveBeenCalled();
    });
  });

  describe("backupCreated", () => {
    it("should call createBackupFx", async () => {
      vi.mocked(adminApiMethods.createBackup).mockResolvedValue({
        name: "backup.sql.gz",
        sizeMb: 1,
        createdAt: "2026-03-30T12:00:00Z",
      });
      vi.mocked(adminApiMethods.getBackupSettings).mockResolvedValue(mockBackupSettingsResponse);

      const scope = fork();
      await allSettled(backupCreated, { scope });

      expect(adminApiMethods.createBackup).toHaveBeenCalled();
    });

    it("should show error notification on failure", async () => {
      vi.mocked(adminApiMethods.createBackup).mockRejectedValue(new Error("fail"));

      const scope = fork();
      await allSettled(backupCreated, { scope });

      expect(scope.getState(notificationsModel.$notification)).toMatchObject({
        message: "Ошибка создания бэкапа",
        type: "error",
      });
    });
  });

  describe("updateBackupSettingsFx", () => {
    it("should show error notification on failure", async () => {
      vi.mocked(adminApiMethods.updateBackupSettings).mockRejectedValue(new Error("fail"));

      const scope = fork();
      await allSettled(updateBackupSettingsFx, {
        scope,
        params: { intervalHours: 12 },
      });

      expect(scope.getState(notificationsModel.$notification)).toMatchObject({
        message: "Ошибка обновления настроек бэкапов",
        type: "error",
      });
    });
  });
});
