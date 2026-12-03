import { describe, it, expect } from "vitest";

import { formatWeekRange } from "@shared";

import { formatPaymentsCount } from "../../../model";
import { formatAppliedPeriod } from "../IncomeHistory.helpers";

describe("formatPaymentsCount", () => {
  it.each([
    [1, "1\u00a0поступление"],
    [2, "2\u00a0поступления"],
    [4, "4\u00a0поступления"],
    [5, "5\u00a0поступлений"],
    [11, "11\u00a0поступлений"],
    [12, "12\u00a0поступлений"],
    [14, "14\u00a0поступлений"],
    [21, "21\u00a0поступление"],
    [22, "22\u00a0поступления"],
    [0, "0\u00a0поступлений"],
  ])("should format %i as «%s»", (count, expected) => {
    expect(formatPaymentsCount(count)).toBe(expected);
  });
});

describe("formatAppliedPeriod", () => {
  it("should format the applied period", () => {
    const range = { startDate: "2026-09-01T00:00:00.000Z", endDate: "2026-09-30T20:00:00.000Z" };
    expect(formatAppliedPeriod(range)).toBe(formatWeekRange(range.startDate, range.endDate));
  });

  it("should name the start year when the period spans two years", () => {
    const range = {
      startDate: new Date(2025, 11, 1).toISOString(),
      endDate: new Date(2026, 7, 12, 23, 59).toISOString(),
    };
    expect(formatAppliedPeriod(range)).toBe("1 декабря 2025 г. — 12 августа 2026 г.");
  });

  it("should return an empty string before a period is applied", () => {
    expect(formatAppliedPeriod(null)).toBe("");
  });
});
