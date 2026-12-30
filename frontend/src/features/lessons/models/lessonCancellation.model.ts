import { isAxiosError } from "axios";
import { createEvent, sample, createStore, createEffect } from "effector";

import { lessonModel, userModel } from "@entities";
import { extractAxiosError, lessonsApi, notificationsModel } from "@shared";
import type { Lesson, LessonCancellationInfo, RefundCancellationChoice } from "@shared";

import { cancellationMessage, prepareCancellation } from "./lessonCancellation.helpers";
import type {
  CancellationCommand,
  CancellationOrigin,
  CancellationRequest,
  CancellationResult,
} from "./lessonCancellation.types";
import * as dialogs from "./lessonsConfirmDialog.model";

const $origin = createStore<CancellationOrigin | null>(null);
const $request = createStore<CancellationRequest | null>(null);
const $submitted = createStore<CancellationCommand | null>(null);
export const $cancellingLesson = createStore<Lesson | null>(null);
export const $cancellationInfo = createStore<LessonCancellationInfo>(null);
export const $refundInfo = $cancellationInfo.map((info) =>
  info && "kind" in info && info.kind === "refund" ? info : null
);
export const $choice = createStore<RefundCancellationChoice | null>(null);
export const $conflict = createStore<string | null>(null);

export const lessonCancelRequested = createEvent<Lesson>();
export const dialogCancellationRequested = createEvent<CancellationRequest>();
export const cancellationContextDismissed = createEvent<CancellationOrigin | "all">();
export const cancellationContextReplaced = createEvent<CancellationOrigin>();
export const lessonCancellationConfirmed = createEvent();
export const choiceChanged = createEvent<RefundCancellationChoice>();
export const cancellationClosed = createEvent();
const requested = createEvent<CancellationRequest>();
const loaded = createEvent<CancellationResult>();

export const getCancellationInfoFx = createEffect(async ({ lesson }: CancellationRequest) => {
  try {
    return await lessonsApi.getCancellationInfo(lesson.id);
  } catch (error) {
    console.error("Failed to get cancellation info");
    throw error;
  }
});

sample({
  clock: lessonCancelRequested,
  fn: (lesson): CancellationRequest => ({ lesson, origin: "list" }),
  target: requested,
});
sample({ clock: dialogCancellationRequested, target: requested });
sample({ clock: requested, target: $request });
sample({ clock: requested, fn: ({ origin }) => origin, target: $origin });
sample({ clock: requested, fn: ({ lesson }) => lesson, target: $cancellingLesson });
sample({
  clock: [requested, cancellationClosed],
  fn: () => null,
  target: [$cancellationInfo, $choice, $submitted],
});
sample({
  clock: [lessonCancelRequested, dialogCancellationRequested, cancellationClosed],
  fn: () => null,
  target: $conflict,
});
sample({
  clock: cancellationContextDismissed,
  source: $origin,
  filter: (origin, dismissed) => Boolean(origin && (dismissed === "all" || dismissed === origin)),
  target: [cancellationClosed, dialogs.confirmDialogClosed],
});
sample({
  clock: cancellationContextReplaced,
  source: $origin,
  filter: (origin, replacement) => origin === replacement,
  target: cancellationClosed,
});
sample({
  clock: cancellationClosed,
  fn: () => null,
  target: [$request, $cancellingLesson, $origin],
});
sample({
  clock: [userModel.logoutUser, userModel.tutorSessionCleared],
  target: [cancellationClosed, dialogs.confirmDialogClosed],
});
sample({
  clock: dialogs.confirmDialogClosed,
  source: $submitted,
  filter: (submitted) => !submitted,
  target: cancellationClosed,
});

sample({ clock: requested, target: getCancellationInfoFx });
sample({
  clock: getCancellationInfoFx.done,
  source: $request,
  filter: (request, { params }) => request === params,
  fn: (_, { params, result }) => ({ lesson: params.lesson, info: result }),
  target: loaded,
});
const failed = sample({
  clock: getCancellationInfoFx.fail,
  source: $request,
  filter: (request, { params }) => request === params,
  fn: (_, failure) => failure,
});
export const cancelledElsewhere = sample({
  clock: failed,
  filter: ({ error }) => isAxiosError(error) && error.response?.status === 409,
  fn: ({ params }) => params,
});
sample({
  clock: cancelledElsewhere,
  fn: ({ lesson }) => lesson.id,
  target: lessonModel.syncLessonFx,
});
sample({
  clock: failed,
  fn: ({ error }) =>
    extractAxiosError(error, "Не удалось проверить оплату. Повторите отмену урока."),
  target: notificationsModel.showErrorEvent,
});
sample({ clock: failed, target: [cancellationClosed, dialogs.confirmDialogClosed] });

sample({ clock: loaded, fn: ({ info }) => info, target: $cancellationInfo });
sample({ clock: loaded, fn: () => null, target: $request });
sample({
  clock: loaded.filterMap(({ lesson, info }) => cancellationMessage(lesson, info) ?? undefined),
  fn: (message) => ({
    open: true,
    title: "Отменить урок",
    message,
    action: lessonCancellationConfirmed,
    severity: "warning" as const,
  }),
  target: dialogs.confirmDialogOpened,
});
sample({ clock: choiceChanged, target: $choice });

const prepared = sample({
  clock: lessonCancellationConfirmed,
  source: {
    lesson: $cancellingLesson,
    info: $cancellationInfo,
    choice: $choice,
    loading: $request,
    pending: lessonModel.updateLessonFx.pending,
  },
  fn: prepareCancellation,
}).filterMap((command) => command ?? undefined);
sample({ clock: prepared, target: [$submitted, lessonModel.updateLesson] });

const conflict = sample({
  clock: lessonModel.updateLessonFx.fail,
  source: { submitted: $submitted, lesson: $cancellingLesson, origin: $origin },
  filter: ({ submitted }, { params, error }) =>
    submitted === params && isAxiosError(error) && error.response?.status === 409,
  fn: ({ lesson, origin }, { error }) => ({
    lesson,
    origin,
    message: extractAxiosError(error, "Условия отмены изменились. Подтвердите выбор заново."),
  }),
});
sample({ clock: conflict, fn: ({ message }) => message, target: $conflict });
sample({
  clock: conflict.filterMap(({ lesson, origin }) =>
    lesson && origin ? { lesson, origin } : undefined
  ),
  target: requested,
});

sample({
  clock: lessonModel.updateLessonFx.doneData,
  source: $cancellingLesson,
  filter: (current, lesson) =>
    Boolean(current && lesson && current.id === lesson.id && lesson.status === "CANCELLED"),
  target: cancellationClosed,
});
