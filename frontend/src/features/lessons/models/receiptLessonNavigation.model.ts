import { createEffect, createEvent, createStore, sample } from "effector";

import { userModel } from "@entities";
import { extractAxiosError, lessonsApi, notificationsModel } from "@shared";

import * as lessonsViewDialogModel from "./lessonsViewDialog.model";
import * as paymentReceiptsModel from "./paymentReceipts.model";

type LessonRequest = { id: string; version: number };

export const receiptLessonOpened = createEvent<string>();
export const loadReceiptLessonFx = createEffect(({ id }: LessonRequest) => lessonsApi.getById(id));
const $version = createStore(0);

const lessonRequested = sample({
  clock: receiptLessonOpened,
  source: $version,
  fn: (version, id) => ({ id, version: version + 1 }),
});
sample({ clock: lessonRequested, fn: ({ version }) => version, target: $version });
sample({ clock: lessonRequested, target: loadReceiptLessonFx });

const loaded = sample({
  clock: loadReceiptLessonFx.done,
  source: $version,
  filter: (version, { params }) => version === params.version,
  fn: (_, { result }) => result,
});
sample({ clock: loaded, target: lessonsViewDialogModel.viewDialogOpened });
sample({ clock: loaded, target: paymentReceiptsModel.receiptDialogClosed });
sample({
  clock: loadReceiptLessonFx.fail,
  source: $version,
  filter: (version, { params }) => version === params.version,
  fn: (_, { error }) => extractAxiosError(error, "Не удалось открыть урок"),
  target: notificationsModel.showErrorEvent,
});
sample({
  clock: [
    paymentReceiptsModel.receiptDialogClosed,
    userModel.logoutUser,
    userModel.tutorSessionCleared,
  ],
  source: $version,
  fn: (version) => version + 1,
  target: $version,
});
