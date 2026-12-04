import { sample } from "effector";

import { lessonModel } from "@entities";
import { extractAxiosError } from "@shared";
import { notificationsModel } from "@shared/model";

import * as lessonActionsModel from "./lessonActions.model";

sample({
  clock: lessonModel.addLessonFx.doneData,
  filter: ({ firstTaxExceptionSkipped }) => !firstTaxExceptionSkipped,
  fn: () => "Урок создан",
  target: notificationsModel.showSuccessEvent,
});

sample({
  clock: lessonModel.addLessonFx.doneData,
  filter: ({ firstTaxExceptionSkipped }) => Boolean(firstTaxExceptionSkipped),
  fn: () =>
    "Урок с ручным налоговым режимом не создан: указанное время занято. Остальные уроки серии созданы.",
  target: notificationsModel.showWarningEvent,
});

sample({
  clock: lessonModel.updateLessonFx.doneData,
  fn: () => "Урок обновлен",
  target: notificationsModel.showSuccessEvent,
});

sample({
  clock: lessonModel.removeLessonFx.doneData,
  fn: () => "Урок удален",
  target: notificationsModel.showSuccessEvent,
});

sample({
  clock: lessonModel.addLessonFx.failData,
  fn: (error) => extractAxiosError(error, "Ошибка при создании урока"),
  target: notificationsModel.showErrorEvent,
});

sample({
  clock: lessonModel.updateLessonFx.failData,
  fn: (error) => extractAxiosError(error, "Ошибка при обновлении урока"),
  target: notificationsModel.showErrorEvent,
});

sample({
  clock: lessonModel.removeLessonFx.failData,
  fn: (error) => extractAxiosError(error, "Ошибка при удалении урока"),
  target: notificationsModel.showErrorEvent,
});

sample({
  clock: lessonActionsModel.refreshPaidLessonFx.failData,
  fn: (error) => extractAxiosError(error, "Не удалось обновить данные урока"),
  target: notificationsModel.showErrorEvent,
});
