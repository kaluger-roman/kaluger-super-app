import { isAxiosError } from "axios";
import { createEffect, createEvent, createStore, sample } from "effector";

import { extractAxiosError } from "@shared";
import type { CreatePaymentReceiptDto } from "@shared";

import * as lessonActionsModel from "./lessonActions.model";
import type { PaymentAttempt } from "./paymentAttempt.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import { canRecordLessonReceipt } from "./paymentRefunds.helpers";
import {
  createsStandaloneReceipt,
  prepareGroupedReceipt,
  prepareSingleReceipt,
} from "./paymentWizard.helpers";
import * as wizard from "./paymentWizard.model";
import type { LessonPaymentChange } from "./paymentWizard.types";
import * as wizardDraft from "./paymentWizardDraft.model";
import * as wizardState from "./paymentWizardState.model";
import { parseReceivedAmount } from "./receivedAmount.helpers";

const $attempt = createStore<PaymentAttempt | null>(null);
export const $error = createStore<string | null>(null);
export const singlePaymentSubmitted = createEvent<string>();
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
    previous: $attempt,
  },
  filter: ({ step, canContinue }) => step === "single" && canContinue,
  fn: ({ entry, single, previous }, requestId) => ({ entry, single, previous, requestId }),
}).filterMap(({ entry, ...payment }) =>
  entry?.kind === "lesson" ? { ...payment, entry } : undefined
);

const legacySingle = sample({
  clock: singleConfirmed,
  filter: ({ entry, single }) => !createsStandaloneReceipt(entry, single),
  fn: ({ entry, single }) => ({
    id: entry.lesson.id,
    date: single.date,
    amount: parseReceivedAmount(single.amount),
    expectedPaymentUpdatedAt: entry.lesson.updatedAt,
    onPaymentChange: entry.onPaymentChange,
  }),
});

sample({
  clock: legacySingle,
  filter: (payment): payment is typeof payment & { onPaymentChange: LessonPaymentChange } =>
    Boolean(payment.onPaymentChange),
  target: saveDeferredSingleFx,
});

sample({
  clock: legacySingle,
  filter: ({ onPaymentChange }) => !onPaymentChange,
  fn: ({ id, date, amount, expectedPaymentUpdatedAt }) => ({
    lessonId: id,
    isPaid: true,
    paymentDate: date,
    receivedAmount: amount,
    expectedPaymentUpdatedAt,
  }),
  target: lessonActionsModel.lessonPaymentChanged,
});

const standaloneConfirmed = sample({
  clock: singleConfirmed,
  filter: ({ entry, single }) => createsStandaloneReceipt(entry, single),
  fn: ({ entry, single, previous, requestId }) =>
    prepareSingleReceipt(entry, single, previous, requestId),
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
  fn: ({ entry, studentId, draft, chosen, previous }, requestId) =>
    prepareGroupedReceipt(studentId, draft, chosen, previous, requestId, entry),
});

const receiptConfirmed = sample({ clock: [groupConfirmed, standaloneConfirmed] });
sample({ clock: receiptConfirmed, fn: ({ attempt }) => attempt, target: $attempt });
sample({
  clock: receiptConfirmed.filterMap(({ editingLessonId, paymentReceipt }) =>
    editingLessonId === null ? undefined : { lessonId: editingLessonId, paymentReceipt }
  ),
  target: receiptDraftStaged,
});
sample({
  clock: receiptConfirmed,
  filter: ({ editingLessonId }) => editingLessonId === null,
  fn: ({ paymentReceipt }) => paymentReceipt,
  target: paymentReceiptsModel.createReceiptFx,
});

const saved = sample({
  clock: paymentReceiptsModel.createReceiptFx.done,
  source: $attempt,
  filter: (attempt, { params }) => attempt?.requestId === params.requestId,
});

sample({ clock: [legacySingle, receiptDraftStaged, saved], target: wizard.paymentWizardClosed });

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
  filter: (attempt, entry) => attempt !== null || Boolean(entry.invalidated),
  fn: (_, entry) =>
    entry.invalidated || entry.receiptAvailable === false || !canRecordLessonReceipt(entry.lesson)
      ? "Текущий урок больше недоступен для этого поступления. Откройте оплату ещё раз."
      : "Текущий урок обновлён. Проверьте доли и подтвердите ещё раз.",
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
  clock: [
    wizardDraft.singleChanged,
    wizardDraft.draftChanged,
    wizard.wizardBackRequested,
    paymentReceiptsModel.createReceiptFx,
  ],
  fn: () => null,
  target: $error,
});
