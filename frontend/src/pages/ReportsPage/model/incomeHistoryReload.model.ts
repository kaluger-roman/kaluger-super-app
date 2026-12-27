import { combine, createEffect, createEvent, createStore, sample } from "effector";

import { lessonModel, studentModel, userModel } from "@entities";
import { lessonsModel, paymentReceiptsModel } from "@features";
import { extractAxiosError, lessonsApi, notificationsModel } from "@shared";

import {
  INCOME_HISTORY_LESSON_NOT_FOUND,
  INCOME_HISTORY_LESSON_OPEN_ERROR,
} from "./incomeHistory.constants";
import { buildReloadRequest, isNotFoundError, isReloadReady } from "./incomeHistory.helpers";
import * as incomeHistoryModel from "./incomeHistory.model";
import * as statisticsModel from "./statistics.model";

const $reloadSource = combine({
  history: incomeHistoryModel.$incomeHistory,
  historyRange: incomeHistoryModel.$historyRange,
  range: statisticsModel.$appliedRange,
});

export const incomeHistoryLessonOpened = createEvent<string>();
export const reportsReloadRequested = createEvent();

const $openLessonVersion = createStore(0);
export const openLessonFx = createEffect(({ id }: { id: string; version: number }) =>
  lessonsApi.getById(id)
);

const openRequested = sample({
  clock: incomeHistoryLessonOpened,
  source: $openLessonVersion,
  fn: (version, id) => ({ id, version: version + 1 }),
});
sample({ clock: openRequested, fn: ({ version }) => version, target: $openLessonVersion });
sample({ clock: openRequested, target: openLessonFx });
sample({
  clock: openLessonFx.done,
  source: $openLessonVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, { result }) => result,
  target: lessonsModel.viewDialogOpened,
});
sample({
  clock: [
    userModel.logoutUser,
    userModel.tutorSessionCleared,
    statisticsModel.ReportsPageGate.close,
  ],
  source: $openLessonVersion,
  fn: (version) => version + 1,
  target: $openLessonVersion,
});

const openFailed = sample({
  clock: openLessonFx.fail,
  source: $openLessonVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, { error }) => error,
});
const lessonNotFound = sample({ clock: openFailed, filter: isNotFoundError });

sample({
  clock: lessonNotFound,
  fn: () => INCOME_HISTORY_LESSON_NOT_FOUND,
  target: notificationsModel.showErrorEvent,
});
sample({ clock: lessonNotFound, target: reportsReloadRequested });

sample({
  clock: openFailed,
  filter: (error) => !isNotFoundError(error),
  fn: (error) => extractAxiosError(error, INCOME_HISTORY_LESSON_OPEN_ERROR),
  target: notificationsModel.showErrorEvent,
});

const studentLessonsTaxChanged = sample({
  clock: studentModel.studentTaxRuleConfirmed,
  filter: ({ changedLessonIds }) => changedLessonIds.length > 0,
});

const reloadRequested = sample({
  clock: [
    reportsReloadRequested,
    lessonModel.updateLessonFx.done,
    lessonModel.removeLessonFx.done,
    paymentReceiptsModel.receiptDataRefreshRequested,
    studentLessonsTaxChanged,
  ],
  source: statisticsModel.ReportsPageGate.status,
  filter: Boolean,
});

sample({
  clock: reloadRequested,
  source: $reloadSource,
  filter: isReloadReady,
  fn: ({ range }) => range,
  target: statisticsModel.statisticsRefreshRequested,
});

// Reloading down to the last loaded day keeps the rendered days and the scroll position.
sample({
  clock: reloadRequested,
  source: $reloadSource,
  filter: isReloadReady,
  fn: buildReloadRequest,
  target: incomeHistoryModel.incomeHistoryRequested,
});
