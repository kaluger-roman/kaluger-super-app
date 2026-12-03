import { createEffect, createEvent, createStore, sample } from "effector";

import { userModel } from "@entities";
import { extractAxiosError, studentsApi } from "@shared";
import type { Student } from "@shared";

import * as paymentReceiptsModel from "./paymentReceipts.model";

export const $students = createStore<Student[]>([]);
export const $error = createStore<string | null>(null);
const $version = createStore(0);
export const retryRequested = createEvent();
export const loadPaymentStudentsFx = createEffect(async (_version: number) => {
  const [active, archived] = await Promise.all([studentsApi.getAll(), studentsApi.getAll(true)]);
  return [...active, ...archived];
});
export const $loading = loadPaymentStudentsFx.pending;

const loadRequested = sample({
  clock: [paymentReceiptsModel.recordDialogOpened, retryRequested],
  source: $version,
  fn: (version) => version + 1,
});
sample({ clock: loadRequested, target: $version });
sample({ clock: loadRequested, target: loadPaymentStudentsFx });

sample({
  clock: loadPaymentStudentsFx.done,
  source: $version,
  filter: (version, { params }) => version === params,
  fn: (_, { result }) => result,
  target: $students,
});
sample({
  clock: loadPaymentStudentsFx.fail,
  source: $version,
  filter: (version, { params }) => version === params,
  fn: (_, { error }) => extractAxiosError(error, "Не удалось загрузить учеников"),
  target: $error,
});

const sessionEnded = [userModel.logoutUser, userModel.tutorSessionCleared];
sample({ clock: [loadRequested, ...sessionEnded], fn: () => [], target: $students });
sample({ clock: [loadRequested, ...sessionEnded], fn: () => null, target: $error });
sample({ clock: sessionEnded, source: $version, fn: (version) => version + 1, target: $version });
