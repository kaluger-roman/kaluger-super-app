import { isAxiosError } from "axios";
import { createEffect, createEvent, createStore, sample } from "effector";

import { extractAxiosError } from "@shared";
import type { CreatePaymentReceiptDto } from "@shared";

import * as lessonActionsModel from "./lessonActions.model";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import type { PaymentAttempt } from "./paymentAttempt.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import { buildReceiptInput } from "./paymentWizard.helpers";
import * as wizard from "./paymentWizard.model";
import type { LessonPaymentChange } from "./paymentWizard.types";
import * as wizardState from "./paymentWizardState.model";
import { parseReceivedAmount } from "./receivedAmount.helpers";

const $attempt = createStore<PaymentAttempt | null>(null);
export const $error = createStore<string | null>(null);
export const singlePaymentSubmitted = createEvent();
export const groupedPaymentSubmitted = createEvent<string>();
export const receiptDraftStaged = createEvent<{
  lessonId: string;
  paymentReceipt: CreatePaymentReceiptDto;
}>();

const saveDeferredSingleFx = createEffect(
  ({
    id,
    date,
    amount,
    onPaymentChange,
  }: {
    id: string;
    date: string;
    amount: number;
    onPaymentChange: LessonPaymentChange;
  }) => {
    onPaymentChange(id, true, date, amount);
  }
);

const singleConfirmed = sample({
  clock: singlePaymentSubmitted,
  source: {
    entry: wizardState.$entry,
    step: wizardState.$step,
    canContinue: wizardState.$canContinue,
    single: wizardState.$single,
  },
  filter: ({ entry, step, canContinue }) =>
    entry?.kind === "lesson" && step === "single" && canContinue,
  fn: ({ entry, single }) => ({
    id: entry?.kind === "lesson" ? entry.lesson.id : "",
    date: single.date,
    amount: parseReceivedAmount(single.amount),
    onPaymentChange: entry?.kind === "lesson" ? entry.onPaymentChange : undefined,
  }),
});

sample({
  clock: singleConfirmed,
  filter: (payment): payment is typeof payment & { onPaymentChange: LessonPaymentChange } =>
    Boolean(payment.onPaymentChange),
  target: saveDeferredSingleFx,
});

sample({
  clock: singleConfirmed,
  filter: ({ onPaymentChange }) => !onPaymentChange,
  fn: ({ id, date, amount }) => ({
    lessonId: id,
    isPaid: true,
    paymentDate: date,
    receivedAmount: amount,
  }),
  target: lessonActionsModel.lessonPaymentChanged,
});

const groupConfirmed = sample({
  clock: groupedPaymentSubmitted,
  source: {
    entry: wizardState.$entry,
    step: wizardState.$step,
    studentId: wizardState.$studentId,
    draft: wizardState.$draft,
    chosen: wizardState.$chosenLessons,
    canContinue: wizardState.$canContinue,
    previous: $attempt,
  },
  filter: ({ entry, step, studentId, canContinue }) =>
    Boolean(entry && step === "distribute" && studentId && canContinue),
  fn: ({ entry, studentId, draft, chosen, previous }, requestId) => {
    const input = buildReceiptInput(studentId!, draft, chosen);
    const attempt = resolvePaymentAttempt(input, previous, requestId);
    return {
      attempt,
      paymentReceipt: { ...input, requestId: attempt.requestId },
      editingLessonId: entry?.kind === "lesson" && entry.onPaymentChange ? entry.lesson.id : null,
    };
  },
});

sample({ clock: groupConfirmed, fn: ({ attempt }) => attempt, target: $attempt });
sample({
  clock: groupConfirmed,
  filter: ({ editingLessonId }) => editingLessonId !== null,
  fn: ({ editingLessonId, paymentReceipt }) => ({ lessonId: editingLessonId!, paymentReceipt }),
  target: receiptDraftStaged,
});
sample({
  clock: groupConfirmed,
  filter: ({ editingLessonId }) => editingLessonId === null,
  fn: ({ paymentReceipt }) => paymentReceipt,
  target: paymentReceiptsModel.createReceiptFx,
});

const saved = sample({
  clock: paymentReceiptsModel.createReceiptFx.done,
  source: $attempt,
  filter: (attempt, { params }) => attempt?.requestId === params.requestId,
});

sample({ clock: [singleConfirmed, receiptDraftStaged, saved], target: wizard.paymentWizardClosed });

const createFailed = sample({
  clock: paymentReceiptsModel.createReceiptFx.fail,
  source: { attempt: $attempt, entry: wizardState.$entry },
  filter: ({ attempt }, { params }) => attempt?.requestId === params.requestId,
  fn: ({ entry }, { error }) => ({ entry, error }),
});
sample({
  clock: createFailed,
  fn: ({ error }) => extractAxiosError(error, "Не удалось записать поступление"),
  target: $error,
});
sample({
  clock: createFailed,
  filter: ({ entry, error }) =>
    entry?.kind === "lesson" && isAxiosError(error) && error.response?.status === 409,
  fn: ({ entry }) => (entry?.kind === "lesson" ? entry.lesson.id : ""),
  target: paymentReceiptsModel.receiptLessonRefreshRequested,
});
sample({
  clock: wizardState.anchorRefreshed,
  source: $attempt,
  filter: (attempt) => attempt !== null,
  fn: (_, { groupStudentId }) =>
    groupStudentId
      ? "Текущий урок обновлён. Проверьте доли и подтвердите ещё раз."
      : "Текущий урок больше недоступен для этого поступления.",
  target: $error,
});
sample({
  clock: [
    wizard.paymentWizardClosed,
    wizard.lessonPaymentOpened,
    paymentReceiptsModel.recordDialogOpened,
  ],
  fn: () => null,
  target: [$attempt, $error],
});
sample({
  clock: [wizard.draftChanged, wizard.wizardBackRequested, paymentReceiptsModel.createReceiptFx],
  fn: () => null,
  target: $error,
});
