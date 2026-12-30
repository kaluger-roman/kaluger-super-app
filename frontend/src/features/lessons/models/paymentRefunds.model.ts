import { isAxiosError } from "axios";
import { createEvent, createStore, sample } from "effector";

import { userModel } from "@entities";
import { extractAxiosError } from "@shared";
import type { Lesson } from "@shared";

import * as view from "./lessonsViewDialog.model";
import * as dialogs from "./paymentDialogsLifecycle.model";
import * as receipts from "./paymentReceipts.model";
import {
  historyPayment,
  hasMultipleLessonPayments,
  isFromReceipt,
  lessonPayment,
  lessonRefundRequest,
  lessonReceiptRefundRequest,
  refundConflictRefresh,
  receiptPayment,
  sourceError,
} from "./paymentRefunds.helpers";
import type {
  RefundConfirmation,
  RefundDetailsInput,
  RefundFormInput,
  RefundPayment,
  RefundRequest,
  RefundResolution,
  RefundTarget,
} from "./paymentRefunds.types";
import * as refundSource from "./paymentRefundSource.model";

const { loadRefundSourceFx } = refundSource;

export const $target = createStore<RefundTarget | null>(null);
export const $source = createStore<RefundPayment | null>(null);
export const $error = createStore<string | null>(null);
export const $confirmation = createStore<RefundConfirmation | null>(null);

export const lessonRefundOpened = createEvent<Lesson>();
export const lessonReceiptRefundOpened = createEvent<{ lessonId: string; receiptId: string }>();
export const refundFormOpened = createEvent<RefundFormInput>();
export const refundDetailsOpened = createEvent<RefundDetailsInput>();
export const blockedRemovalOpened = createEvent<string>();
export const receiptDetailsRequested = createEvent<string>();
export const refundClosed = createEvent();
export const confirmationClosed = createEvent();
export const mutationFailed = createEvent<Error>();
export const refundRecordSelected = createEvent<string>();
const requested = createEvent<RefundRequest>();
const resolved = createEvent<RefundResolution>();

sample({
  clock: [dialogs.PaymentDialogsGate.close, userModel.logoutUser, userModel.tutorSessionCleared],
  target: [refundClosed, confirmationClosed],
});
sample({
  clock: [
    view.viewDialogOpened,
    view.viewDialogClosed,
    view.editFromViewRequested,
    view.rescheduleFromViewRequested,
    view.deleteFromViewRequested,
  ],
  source: $target,
  filter: (target) => target?.location === "lesson",
  target: refundClosed,
});
sample({
  clock: receipts.receiptDialogClosed,
  source: $target,
  filter: isFromReceipt,
  target: refundClosed,
});
sample({
  clock: receipts.receiptDialogOpened,
  source: $target,
  filter: (target, id) => isFromReceipt(target) && target?.id !== id,
  target: refundClosed,
});
sample({
  clock: [
    confirmationClosed,
    view.viewDialogOpened,
    view.viewDialogClosed,
    receipts.receiptDialogClosed,
    requested,
  ],
  fn: () => null,
  target: $confirmation,
});

const lessonRefundRequested = lessonRefundOpened.filterMap((lesson) =>
  hasMultipleLessonPayments(lesson) ? undefined : lessonRefundRequest(lesson)
);
sample({
  clock: [lessonRefundRequested, lessonReceiptRefundOpened.map(lessonReceiptRefundRequest)],
  target: requested,
});
sample({
  clock: refundFormOpened,
  fn: ({ payment, location }) => ({
    target: { kind: payment.kind, id: payment.id, location },
    source: historyPayment(payment),
  }),
  target: requested,
});
sample({
  clock: refundDetailsOpened,
  fn: ({ receiptId, refundId, fromReceipt }) => ({
    target: {
      kind: "receipt" as const,
      id: receiptId,
      location: "details" as const,
      refundId,
      fromReceipt,
    },
  }),
  target: requested,
});
sample({
  clock: blockedRemovalOpened,
  fn: (id) => ({ target: { kind: "receipt" as const, id, location: "blocked" as const } }),
  target: requested,
});
sample({
  clock: refundRecordSelected,
  source: $target,
  filter: Boolean,
  fn: (target, refundId) => ({ ...target, refundId }),
  target: $target,
});
sample({ clock: requested, fn: ({ target }) => target, target: $target });
sample({ clock: refundClosed, fn: () => null, target: $target });
sample({ clock: [requested, refundClosed], fn: () => null, target: [$error, $source] });
sample({
  clock: requested.filterMap(({ target, source }) =>
    source ? { target, payment: source } : undefined
  ),
  target: resolved,
});
sample({
  clock: requested.filterMap(({ target, source }) => (source ? undefined : target)),
  target: loadRefundSourceFx,
});

sample({
  clock: loadRefundSourceFx.done,
  source: $target,
  filter: (target, { params }) => target === params,
  fn: (_, { params, result }) => ({
    target: params,
    payment: "kind" in result ? receiptPayment(result) : lessonPayment(result),
  }),
  target: resolved,
});

sample({
  clock: loadRefundSourceFx.fail,
  source: $target,
  filter: (target, { params }) => target === params,
  fn: (_, { error }) =>
    error instanceof Error && error.message === refundSource.selectReceiptError
      ? error.message
      : extractAxiosError(error, "Не удалось получить данные оплаты. Откройте её ещё раз."),
  target: $error,
});

const checked = resolved.map(({ target, payment }) => {
  const openReceipt = target.location === "blocked" && payment.records.length === 0;
  return { payment, openReceipt, error: openReceipt ? null : sourceError(target, payment) };
});
sample({ clock: checked.filterMap(({ error }) => error ?? undefined), target: $error });
sample({
  clock: checked.filterMap(({ error, payment, openReceipt }) =>
    error || openReceipt ? undefined : payment
  ),
  target: $source,
});
sample({
  clock: checked.filterMap(({ payment, openReceipt }) => (openReceipt ? payment.id : undefined)),
  target: receiptDetailsRequested,
});
sample({ clock: receiptDetailsRequested, target: receipts.receiptDialogOpened });
sample({ clock: receiptDetailsRequested, target: refundClosed });
sample({
  clock: mutationFailed,
  fn: (error) => extractAxiosError(error, "Не удалось сохранить изменения. Повторите попытку."),
  target: $error,
});

const conflict = sample({
  clock: mutationFailed,
  source: { target: $target, payment: $source },
  fn: ({ target, payment }, error) =>
    target &&
    isAxiosError(error) &&
    (error.response?.status === 409 || error.response?.status === 404)
      ? { target, payment }
      : null,
}).filterMap((conflict) => conflict ?? undefined);
const dataRefresh = conflict.map(refundConflictRefresh);
sample({ clock: dataRefresh, target: receipts.receiptDataRefreshRequested });
sample({
  clock: dataRefresh,
  source: receipts.$receiptId,
  filter: (id, refresh) => id !== null && id === refresh.receiptId,
  target: receipts.receiptReloadRequested,
});
sample({ clock: conflict, fn: () => null, target: $source });
sample({ clock: conflict, fn: ({ target }) => target, target: loadRefundSourceFx });
