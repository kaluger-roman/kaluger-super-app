import { allSettled, createWatch, fork } from "effector";
import { http, HttpResponse } from "msw";
import { describe, it, expect, vi } from "vitest";

import { toLocalEndOfDay, toLocalStartOfDay } from "@features";

import { makeStatistics } from "./statistics.fixtures";
import { server } from "../../../../__tests__/mocks/server";
import * as incomeHistoryModel from "../incomeHistory.model";
import * as statisticsModel from "../statistics.model";

const START = new Date(2026, 8, 1, 15, 30);
const END = new Date(2026, 8, 30, 9, 0);
const PERIOD = { startDate: toLocalStartOfDay(START), endDate: toLocalEndOfDay(END) };

const createScope = () => {
  const loadStatistics = vi.fn().mockResolvedValue(null);
  const scope = fork({
    values: [
      [statisticsModel.$startDate, START],
      [statisticsModel.$endDate, END],
    ],
    handlers: [
      [statisticsModel.loadStatisticsFx, loadStatistics],
      [incomeHistoryModel.loadIncomeHistoryFx, vi.fn().mockResolvedValue(null)],
    ],
  });
  const periodApplied = vi.fn();
  createWatch({ unit: statisticsModel.periodApplied, fn: periodApplied, scope });
  return { scope, loadStatistics, periodApplied };
};

describe("statistics.model", () => {
  it("should apply the day-bounded period when the reports page opens", async () => {
    const { scope, loadStatistics, periodApplied } = createScope();

    await allSettled(statisticsModel.ReportsPageGate.open, { scope, params: {} });

    expect(periodApplied).toHaveBeenCalledWith(PERIOD);
    expect(scope.getState(statisticsModel.$appliedRange)).toEqual(PERIOD);
    expect(loadStatistics).toHaveBeenCalledWith({ range: PERIOD, version: 1 });
  });

  it("should apply the period on «Обновить»", async () => {
    const { scope, loadStatistics, periodApplied } = createScope();

    await allSettled(statisticsModel.statisticsLoadRequested, { scope });

    expect(periodApplied).toHaveBeenCalledWith(PERIOD);
    expect(scope.getState(statisticsModel.$appliedRange)).toEqual(PERIOD);
    expect(loadStatistics).toHaveBeenCalledTimes(1);
  });

  it("should not change the applied period until «Обновить» is pressed", async () => {
    const { scope, loadStatistics } = createScope();
    await allSettled(statisticsModel.ReportsPageGate.open, { scope, params: {} });

    await allSettled(statisticsModel.startDateChanged, { scope, params: new Date(2026, 7, 1) });
    await allSettled(statisticsModel.endDateChanged, { scope, params: new Date(2026, 7, 31) });

    expect(scope.getState(statisticsModel.$appliedRange)).toEqual(PERIOD);
    expect(loadStatistics).toHaveBeenCalledTimes(1);
  });
});

describe("refund statistics response", () => {
  const ready = makeStatistics({
    completedLessons: 1,
    totalLessons: 1,
    earnings: -300,
    refundsInRangeSum: 300,
    refundsInRangeCount: 1,
    netPaymentsInRangeSum: -300,
    averageLessonPrice: 700,
  });
  it.each([
    "refundsInRangeSum",
    "refundsInRangeCount",
    "netPaymentsInRangeSum",
    "averageLessonPrice",
  ] as const)("rejects an incomplete server response missing %s", async (field) => {
    server.use(
      http.get("*/api/statistics", () => HttpResponse.json({ ...ready, [field]: undefined }))
    );
    const scope = fork();
    await allSettled(statisticsModel.loadStatisticsFx, {
      scope,
      params: { range: PERIOD, version: 1 },
    });
    expect(scope.getState(statisticsModel.$statistics)).toBeNull();
    expect(scope.getState(statisticsModel.$error)).toBe("Не удалось загрузить статистику");
  });
  it("accepts a negative cash flow and the supplied average", async () => {
    server.use(http.get("*/api/statistics", () => HttpResponse.json(ready)));
    const scope = fork();
    await allSettled(statisticsModel.loadStatisticsFx, {
      scope,
      params: { range: PERIOD, version: 1 },
    });
    expect(scope.getState(statisticsModel.$statistics)).toEqual(ready);
    expect(scope.getState(statisticsModel.$error)).toBeNull();
  });
});
