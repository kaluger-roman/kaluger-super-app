import { describe, it, expect } from "vitest";

import { isBackupSettingsValid, prepareBackupSettings } from "../adminData.helpers";

describe("features/admin/models/adminData.helpers", () => {
  describe("isBackupSettingsValid", () => {
    it("should return true for valid settings", () => {
      expect(isBackupSettingsValid({ intervalHours: "6", maxStorageMb: "300" })).toBe(true);
    });

    it("should return false when intervalHours is too small", () => {
      expect(isBackupSettingsValid({ intervalHours: "0", maxStorageMb: "300" })).toBe(false);
    });

    it("should return false when intervalHours is too large", () => {
      expect(isBackupSettingsValid({ intervalHours: "169", maxStorageMb: "300" })).toBe(false);
    });

    it("should return false when maxStorageMb is too small", () => {
      expect(isBackupSettingsValid({ intervalHours: "6", maxStorageMb: "5" })).toBe(false);
    });

    it("should return false when maxStorageMb is too large", () => {
      expect(isBackupSettingsValid({ intervalHours: "6", maxStorageMb: "10001" })).toBe(false);
    });

    it("should return false for non-numeric input", () => {
      expect(isBackupSettingsValid({ intervalHours: "abc", maxStorageMb: "300" })).toBe(false);
    });

    it.each([
      { intervalHours: "", maxStorageMb: "300" },
      { intervalHours: "1.5", maxStorageMb: "300" },
      { intervalHours: "6", maxStorageMb: "10000.5" },
      { intervalHours: "1e3", maxStorageMb: "300" },
    ])("should reject invalid number inputs (%j)", (input) => {
      expect(isBackupSettingsValid(input)).toBe(false);
    });

    it("should accept the inclusive lower limits", () => {
      expect(isBackupSettingsValid({ intervalHours: "1", maxStorageMb: "10" })).toBe(true);
    });
  });

  describe("prepareBackupSettings", () => {
    it("should parse string values to numbers", () => {
      const result = prepareBackupSettings({
        intervalHours: "12",
        maxStorageMb: "500",
      });

      expect(result).toEqual({ intervalHours: 12, maxStorageMb: 500 });
    });

    it("should keep the numeric value of exponential notation", () => {
      expect(prepareBackupSettings({ intervalHours: "1e2", maxStorageMb: "3e2" })).toEqual({
        intervalHours: 100,
        maxStorageMb: 300,
      });
    });
  });
});
