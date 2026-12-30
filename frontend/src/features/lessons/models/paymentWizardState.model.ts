import { combine, createStore, sample } from "effector";

import { getLessonDisplayName } from "@shared";
import type { PaymentCandidate } from "@shared";

import { isPaymentDraftComplete, isValidPaymentShare } from "./paymentAmounts.helpers";
import type { PaymentDraft } from "./paymentDistribution.types";
import { toAnchorCandidate } from "./paymentPresentation.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import { canRecordLessonReceipt } from "./paymentRefunds.helpers";
import * as paymentStudentsModel from "./paymentStudents.model";
import {
  candidateRemaining,
  createsStandaloneReceipt,
  needsPaymentAnchorRefresh,
  refreshDraftAnchor,
  refreshSinglePayment,
  updatePaymentAnchor,
} from "./paymentWizard.helpers";
import type {
  PaymentWizardEntry,
  PaymentWizardStep,
  SinglePaymentDraft,
} from "./paymentWizard.types";
import { validateReceivedAmount } from "./receivedAmount.helpers";

export const emptyDraft: PaymentDraft = { date: "", amount: "", allocations: [] };
export const emptySingle: SinglePaymentDraft = { date: "", amount: "" };

export const $entry = createStore<PaymentWizardEntry | null>(null);
export const $step = createStore<PaymentWizardStep>("single");
export const $studentId = createStore<string | null>(null);
export const $selectedLessons = createStore<PaymentCandidate[]>([]);
export const $single = createStore(emptySingle);
export const $draft = createStore(emptyDraft);
const refreshableAnchor = $entry.updates.filterMap((entry) =>
  entry?.kind === "lesson" && needsPaymentAnchorRefresh(entry.lesson) ? entry.lesson.id : undefined
);
sample({ clock: refreshableAnchor, target: paymentReceiptsModel.receiptLessonRefreshRequested });

const anchorChange = sample({
  clock: paymentReceiptsModel.receiptLessonRefreshed,
  source: $entry,
  fn: (entry, lesson) => {
    const updated = updatePaymentAnchor(entry, lesson);
    return entry?.kind === "lesson" && updated ? { previous: entry.lesson, updated } : undefined;
  },
}).filterMap((change) => change);
export const anchorRefreshed = sample({
  clock: anchorChange,
  fn: ({ updated }) => updated,
});
sample({ clock: anchorRefreshed, target: $entry });
sample({
  clock: anchorChange,
  source: $single,
  fn: (single, { previous, updated }) => refreshSinglePayment(single, previous, updated.lesson),
  target: $single,
});
sample({
  clock: anchorRefreshed,
  source: $draft,
  filter: (draft) => draft.allocations.length > 0,
  fn: (draft, { lesson }) => refreshDraftAnchor(draft, lesson),
  target: $draft,
});

export const $anchor = $entry.map((entry) =>
  entry?.kind === "lesson" ? toAnchorCandidate(entry.lesson) : null
);
export const $selectedStudent = combine(
  $studentId,
  paymentStudentsModel.$students,
  (id, students) => students.find((student) => student.id === id) ?? null
);
export const $studentName = combine(
  $entry,
  $selectedStudent,
  (entry, student) =>
    student?.name ?? (entry?.kind === "lesson" ? getLessonDisplayName(entry.lesson) : "")
);
export const $chosenLessons = combine($anchor, $selectedLessons, (anchor, selected) =>
  anchor ? [anchor, ...selected] : selected
);
export const $chosenTotal = $chosenLessons.map(
  (lessons) =>
    lessons.reduce((total, lesson) => total + Math.round(candidateRemaining(lesson) * 100), 0) / 100
);
export const $singleAmountError = combine($single, $entry, (single, entry) => {
  const error = validateReceivedAmount(single.amount);
  if (error || entry?.kind !== "lesson" || !createsStandaloneReceipt(entry, single)) return error;
  return isValidPaymentShare(single.amount) ? null : "Укажите положительную сумму.";
});
export const $canContinue = combine(
  {
    step: $step,
    entry: $entry,
    studentId: $studentId,
    selected: $selectedLessons,
    error: $singleAmountError,
    single: $single,
    draft: $draft,
    pending: paymentReceiptsModel.createReceiptFx.pending,
  },
  ({ step, entry, studentId, selected, error, single, draft, pending }) => {
    if (
      pending ||
      (entry?.kind === "lesson" &&
        (entry.invalidated ||
          needsPaymentAnchorRefresh(entry.lesson) ||
          ((step === "pick" || step === "distribute") && !entry.groupStudentId)))
    )
      return false;
    if (step === "student") return studentId !== null;
    if (step === "pick") return selected.length > 0;
    if (step === "single") {
      return (
        error === null &&
        entry?.kind === "lesson" &&
        entry.lesson.status !== "CANCELLED" &&
        (!entry.lesson.isPaid || canRecordLessonReceipt(entry.lesson)) &&
        (!createsStandaloneReceipt(entry, single) ||
          (canRecordLessonReceipt(entry.lesson) &&
            entry.receiptAvailable !== false &&
            Boolean(single.date)))
      );
    }
    return isPaymentDraftComplete(draft);
  }
);
