import { createEvent, sample } from "effector";

import { userModel } from "@entities";
import { toDateKey } from "@shared";
import type { PaymentCandidate } from "@shared";

import * as paymentCandidatesModel from "./paymentCandidates.model";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import { canRecordLessonReceipt } from "./paymentRefunds.helpers";
import {
  candidateRemaining,
  defaultSinglePayment,
  needsPaymentAnchorRefresh,
  preparePaymentDraft,
  refreshSelectedCandidates,
} from "./paymentWizard.helpers";
import type {
  LessonPaymentEntry,
  PaymentWizardEntry,
  PaymentWizardStep,
} from "./paymentWizard.types";
import * as paymentWizardStateModel from "./paymentWizardState.model";
import { toReceivedAmountInput } from "./receivedAmount.helpers";

const {
  emptyDraft,
  $entry,
  $step,
  $studentId,
  $selectedLessons,
  $single,
  $draft,
  $anchor,
  $chosenLessons,
  $canContinue,
} = paymentWizardStateModel;

export const lessonPaymentOpened = createEvent<LessonPaymentEntry>();
export const paymentWizardClosed = createEvent();
export const studentChosen = createEvent<string | null>();
export const candidateToggled = createEvent<PaymentCandidate>();
export const addLessonsRequested = createEvent();
export const wizardBackRequested = createEvent();
export const wizardContinued = createEvent<"student" | "pick">();

const reportEntryCreated = sample({
  clock: paymentReceiptsModel.recordDialogOpened,
  fn: (): PaymentWizardEntry => ({ kind: "reports", reference: new Date().toISOString() }),
});

const lessonEntryCreated = sample({
  clock: lessonPaymentOpened,
  fn: (entry): LessonPaymentEntry =>
    canRecordLessonReceipt(entry.lesson) ? entry : { ...entry, groupStudentId: null },
});
const wizardOpened = sample({ clock: [lessonEntryCreated, reportEntryCreated] });
sample({ clock: wizardOpened, target: $entry });

sample({
  clock: wizardOpened,
  fn: (entry): PaymentWizardStep => (entry.kind === "lesson" ? "single" : "student"),
  target: $step,
});
sample({
  clock: wizardOpened,
  fn: (entry) => (entry.kind === "lesson" ? entry.groupStudentId : null),
  target: $studentId,
});
sample({
  clock: wizardOpened,
  fn: (entry) =>
    entry.kind === "lesson"
      ? defaultSinglePayment(entry.lesson)
      : { date: toDateKey(entry.reference), amount: "" },
  target: $single,
});

const studentChanged = sample({
  clock: studentChosen,
  source: $studentId,
  filter: (previous, next) => previous !== next,
  fn: (_, next) => next,
});

sample({ clock: studentChanged, target: $studentId });
sample({ clock: [wizardOpened, studentChanged], fn: () => [], target: $selectedLessons });
sample({ clock: [wizardOpened, studentChanged], fn: () => emptyDraft, target: $draft });
sample({
  clock: candidateToggled,
  source: $selectedLessons,
  fn: (selected, lesson) =>
    selected.some(({ id }) => id === lesson.id)
      ? selected.filter(({ id }) => id !== lesson.id)
      : [...selected, lesson],
  target: $selectedLessons,
});
sample({
  clock: paymentCandidatesModel.$candidatePage.updates,
  source: $selectedLessons,
  fn: refreshSelectedCandidates,
  target: $selectedLessons,
});
const studentContinued = sample({
  clock: wizardContinued,
  source: $step,
  filter: (step, clickedStep) => clickedStep === "student" && step === "student",
});

const retryAnchorRefresh = sample({ clock: addLessonsRequested, source: $entry }).filterMap(
  (entry) =>
    entry?.kind === "lesson" && needsPaymentAnchorRefresh(entry.lesson)
      ? entry.lesson.id
      : undefined
);
sample({ clock: retryAnchorRefresh, target: paymentReceiptsModel.receiptLessonRefreshRequested });

const startPicking = sample({
  clock: [addLessonsRequested, studentContinued],
  source: { entry: $entry, step: $step, studentId: $studentId },
  filter: (
    state
  ): state is {
    entry: PaymentWizardEntry;
    step: PaymentWizardStep;
    studentId: string;
  } =>
    Boolean(
      state.entry &&
      state.studentId &&
      (state.step === "single" || state.step === "student") &&
      (state.entry.kind !== "lesson" ||
        (!state.entry.invalidated && !needsPaymentAnchorRefresh(state.entry.lesson)))
    ),
});

sample({
  clock: startPicking,
  fn: ({ entry, studentId }) => ({
    studentId,
    reference: entry.kind === "lesson" ? entry.lesson.startTime : entry.reference,
    ...(entry.kind === "lesson" ? { anchorLessonId: entry.lesson.id } : {}),
  }),
  target: paymentCandidatesModel.candidatePickerOpened,
});
sample({ clock: startPicking, fn: (): PaymentWizardStep => "pick", target: $step });

const draftEntered = sample({
  clock: wizardContinued,
  source: {
    step: $step,
    canContinue: $canContinue,
    draft: $draft,
    chosen: $chosenLessons,
    anchor: $anchor,
    single: $single,
  },
  filter: ({ step, canContinue }, clickedStep) =>
    clickedStep === "pick" && step === "pick" && canContinue,
});

sample({
  clock: draftEntered,
  fn: ({ draft, chosen, anchor, single }) => {
    const enteredAmount =
      anchor &&
      (single.amountEdited || single.amount !== toReceivedAmountInput(candidateRemaining(anchor)))
        ? single.amount
        : undefined;
    return preparePaymentDraft(
      draft,
      chosen,
      single.date,
      enteredAmount,
      anchor ? single.taxOverride : undefined
    );
  },
  target: $draft,
});
sample({ clock: draftEntered, fn: (): PaymentWizardStep => "distribute", target: $step });

sample({
  clock: wizardBackRequested,
  source: { step: $step, anchor: $anchor },
  fn: ({ step, anchor }): PaymentWizardStep =>
    step === "distribute" ? "pick" : anchor ? "single" : "student",
  target: $step,
});

const wizardReset = [paymentWizardClosed, userModel.logoutUser, userModel.tutorSessionCleared];
sample({ clock: wizardReset, fn: () => null, target: [$entry, $studentId] });
sample({ clock: wizardReset, fn: () => [], target: $selectedLessons });
sample({ clock: wizardReset, fn: () => emptyDraft, target: $draft });
sample({ clock: wizardReset, target: paymentCandidatesModel.candidatePickerClosed });
