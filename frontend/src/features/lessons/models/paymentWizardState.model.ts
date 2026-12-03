import { combine, createStore } from "effector";

import { getLessonDisplayName } from "@shared";
import type { PaymentCandidate } from "@shared";

import { isPaymentDraftComplete } from "./paymentAmounts.helpers";
import type { PaymentDraft } from "./paymentDistribution.types";
import { toAnchorCandidate } from "./paymentPresentation.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import * as paymentStudentsModel from "./paymentStudents.model";
import type { PaymentWizardEntry, PaymentWizardStep } from "./paymentWizard.types";
import { validateReceivedAmount } from "./receivedAmount.helpers";

export const emptyDraft: PaymentDraft = { date: "", amount: "", allocations: [] };
export const emptySingle = { date: "", amount: "" };

export const $entry = createStore<PaymentWizardEntry | null>(null);
export const $step = createStore<PaymentWizardStep>("single");
export const $studentId = createStore<string | null>(null);
export const $selectedLessons = createStore<PaymentCandidate[]>([]);
export const $single = createStore(emptySingle);
export const $draft = createStore(emptyDraft);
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
export const $singleAmountError = $single.map(({ amount }) => validateReceivedAmount(amount));
export const $canContinue = combine(
  {
    step: $step,
    entry: $entry,
    studentId: $studentId,
    selected: $selectedLessons,
    error: $singleAmountError,
    draft: $draft,
    pending: paymentReceiptsModel.createReceiptFx.pending,
  },
  ({ step, entry, studentId, selected, error, draft, pending }) => {
    if (
      pending ||
      ((step === "pick" || step === "distribute") &&
        entry?.kind === "lesson" &&
        !entry.groupStudentId)
    )
      return false;
    if (step === "student") return studentId !== null;
    if (step === "pick") return selected.length > 0;
    if (step === "single") {
      return (
        error === null &&
        entry?.kind === "lesson" &&
        !entry.lesson.isPaid &&
        entry.lesson.status !== "CANCELLED"
      );
    }
    return isPaymentDraftComplete(draft);
  }
);
