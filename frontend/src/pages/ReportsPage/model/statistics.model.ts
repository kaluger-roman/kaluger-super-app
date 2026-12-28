import { createStore, createEvent, createEffect, sample } from "effector";
import { createGate } from "effector-react";

import { userModel } from "@entities";
import { toLocalStartOfDay, toLocalEndOfDay } from "@features";
import type { Statistics } from "@shared";
import { statisticsApi } from "@shared";

import type { ReportsPeriod } from "./statistics.types";

export const ReportsPageGate = createGate();

export const startDateChanged = createEvent<Date | null>();
export const endDateChanged = createEvent<Date | null>();
export const statisticsLoadRequested = createEvent();
export const periodApplied = createEvent<ReportsPeriod>();
export const statisticsRefreshRequested = createEvent<ReportsPeriod>();

export const $statistics = createStore<Statistics | null>(null);
export const $startDate = createStore<Date>(
  new Date(new Date().getFullYear(), new Date().getMonth(), 1)
);
export const $endDate = createStore<Date>(new Date());
export const $isLoading = createStore<boolean>(false);
export const $error = createStore<string | null>(null);
// The period the cards and the history were loaded for; the date fields may
// already differ until «Обновить» is pressed.
export const $appliedRange = createStore<ReportsPeriod | null>(null);
const $latestRequestVersion = createStore(0);

export const loadStatisticsFx = createEffect(
  async ({ range }: { range: ReportsPeriod; version: number }) => {
    const response = await statisticsApi.getStatistics(range);
    const statistics = response.data;
    if (
      !statistics ||
      ![
        statistics.refundsInRangeSum,
        statistics.refundsInRangeCount,
        statistics.netPaymentsInRangeSum,
        statistics.averageLessonPrice,
      ].every(Number.isFinite)
    ) {
      throw new Error("Сервер вернул неполные данные статистики");
    }
    return statistics;
  }
);

sample({
  clock: startDateChanged,
  fn: (date) => date || new Date(),
  target: $startDate,
});

sample({
  clock: endDateChanged,
  fn: (date) => date || new Date(),
  target: $endDate,
});

sample({
  clock: loadStatisticsFx,
  fn: ({ version }) => version,
  target: $latestRequestVersion,
});

sample({
  clock: loadStatisticsFx,
  fn: () => true,
  target: $isLoading,
});

sample({
  clock: loadStatisticsFx.finally,
  source: $latestRequestVersion,
  filter: (version, { params }) => version === params.version,
  fn: () => false,
  target: $isLoading,
});

sample({
  clock: loadStatisticsFx.done,
  source: $latestRequestVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, { result }) => result,
  target: $statistics,
});

sample({
  clock: loadStatisticsFx.fail,
  source: $latestRequestVersion,
  filter: (version, { params }) => version === params.version,
  fn: () => "Не удалось загрузить статистику",
  target: $error,
});

sample({
  clock: loadStatisticsFx,
  fn: () => null,
  target: $error,
});

sample({
  clock: [ReportsPageGate.open, statisticsLoadRequested],
  source: { startDate: $startDate, endDate: $endDate },
  fn: ({ startDate, endDate }) => ({
    startDate: toLocalStartOfDay(startDate),
    endDate: toLocalEndOfDay(endDate),
  }),
  target: periodApplied,
});

sample({ clock: periodApplied, target: $appliedRange });
sample({
  clock: [periodApplied, statisticsRefreshRequested],
  source: $latestRequestVersion,
  fn: (previous, range) => ({ range, version: previous + 1 }),
  target: loadStatisticsFx,
});

const sessionEnded = [userModel.logoutUser, userModel.tutorSessionCleared];

sample({
  clock: sessionEnded,
  fn: () => null,
  target: [$statistics, $appliedRange, $error],
});
sample({ clock: sessionEnded, fn: () => false, target: $isLoading });
sample({
  clock: sessionEnded,
  source: $latestRequestVersion,
  fn: (version) => version + 1,
  target: $latestRequestVersion,
});
