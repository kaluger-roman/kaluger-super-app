import { combine, createEvent, createStore, sample } from "effector";

import type { PaymentCandidate } from "@shared";

import * as paymentCandidatesModel from "./paymentCandidates.model";
import type { PaymentDraft } from "./paymentDistribution.types";
import { toPaymentLesson } from "./paymentPresentation.helpers";
import { receiptToDraft } from "./paymentReceiptEditor.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import { candidateRemaining, refreshSelectedCandidates } from "./paymentWizard.helpers";

type EditorStage = "details" | "edit" | "pick" | "split" | "void";

const emptyDraft: PaymentDraft = { date: "", amount: "", allocations: [] };
export const $stage = createStore<EditorStage>("details");
export const $editDraft = createStore<PaymentDraft>(emptyDraft);
export const $addedCandidates = createStore<PaymentCandidate[]>([]);
export const $pickedCandidates = createStore<PaymentCandidate[]>([]);
export const $splitDates = createStore<Record<string, string>>({});
export const $confirmedNoMoney = createStore(false);
export const $confirmDate = createStore(false);
export const $unavailableLessonIds = combine(
  paymentReceiptsModel.$receipt,
  $editDraft,
  $addedCandidates,
  (receipt, draft, added) => [
    ...(receipt?.allocations.flatMap(({ lessonId }) => (lessonId ? [lessonId] : [])) ?? []),
    ...added
      .filter(({ id }) => draft.allocations.some(({ lesson }) => lesson.id === id))
      .map(({ id }) => id),
  ]
);
export const $saving = combine(
  paymentReceiptsModel.updateReceiptFx.pending,
  paymentReceiptsModel.splitReceiptFx.pending,
  paymentReceiptsModel.voidReceiptFx.pending,
  (editing, splitting, voiding) => editing || splitting || voiding
);

export const editorStageChanged = createEvent<EditorStage>();
export const editDraftChanged = createEvent<PaymentDraft>();
export const splitDateChanged = createEvent<{ allocationId: string; date: string }>();
export const noMoneyConfirmed = createEvent<boolean>();
export const dateConfirmationChanged = createEvent<boolean>();
export const addAllocationRequested = createEvent();
export const candidateChosen = createEvent<PaymentCandidate>();
export const pickedCandidatesApplied = createEvent();
export const submitReceiptEdit = createEvent<string>();
export const submitReceiptSplit = createEvent<string>();
export const submitReceiptVoid = createEvent<string>();

sample({ clock: editorStageChanged, target: $stage });
sample({
  clock: paymentReceiptsModel.receiptDialogOpened,
  fn: (): EditorStage => "details",
  target: $stage,
});
sample({ clock: editDraftChanged, target: $editDraft });
sample({ clock: noMoneyConfirmed, target: $confirmedNoMoney });
sample({ clock: dateConfirmationChanged, target: $confirmDate });
sample({
  clock: editorStageChanged,
  filter: (stage) => stage === "void",
  fn: () => false,
  target: $confirmedNoMoney,
});

const openEdit = sample({
  clock: editorStageChanged,
  source: paymentReceiptsModel.$receipt,
  filter: (receipt, stage) => receipt !== null && stage === "edit",
});
sample({ clock: openEdit, fn: (receipt) => receiptToDraft(receipt!), target: $editDraft });
sample({ clock: openEdit, fn: () => [], target: [$addedCandidates, $pickedCandidates] });
sample({
  clock: [
    openEdit,
    paymentReceiptsModel.receiptDialogOpened,
    paymentReceiptsModel.receiptDialogClosed,
    paymentReceiptsModel.receiptReloadRequested,
  ],
  fn: () => false,
  target: $confirmDate,
});

sample({
  clock: editorStageChanged,
  source: paymentReceiptsModel.$receipt,
  filter: (receipt, stage) => receipt !== null && stage === "split",
  fn: (receipt) =>
    Object.fromEntries(
      receipt!.allocations.map(({ allocationId }) => [allocationId, receipt!.date])
    ),
  target: $splitDates,
});
sample({
  clock: splitDateChanged,
  source: $splitDates,
  fn: (dates, { allocationId, date }) => ({ ...dates, [allocationId]: date }),
  target: $splitDates,
});

const pickOpened = sample({
  clock: addAllocationRequested,
  source: paymentReceiptsModel.$receipt,
  filter: (receipt) => Boolean(receipt?.studentId),
});

sample({
  clock: pickOpened,
  fn: (receipt) => ({ studentId: receipt!.studentId!, reference: new Date().toISOString() }),
  target: paymentCandidatesModel.candidatePickerOpened,
});
sample({ clock: pickOpened, fn: (): EditorStage => "pick", target: $stage });
sample({ clock: pickOpened, fn: () => [], target: $pickedCandidates });

sample({
  clock: candidateChosen,
  source: { picked: $pickedCandidates, unavailable: $unavailableLessonIds, stage: $stage },
  filter: ({ unavailable, stage }, candidate) =>
    stage === "pick" && !unavailable.includes(candidate.id),
  fn: ({ picked: chosen }, candidate) =>
    chosen.some(({ id }) => id === candidate.id)
      ? chosen.filter(({ id }) => id !== candidate.id)
      : [...chosen, candidate],
  target: $pickedCandidates,
});

sample({
  clock: paymentCandidatesModel.$candidatePage.updates,
  source: $pickedCandidates,
  fn: refreshSelectedCandidates,
  target: $pickedCandidates,
});
const additionsPrepared = sample({
  clock: pickedCandidatesApplied,
  source: { picked: $pickedCandidates, draft: $editDraft },
  fn: ({ picked, draft }) => ({
    draft,
    additions: picked.filter(({ id }) => !draft.allocations.some(({ lesson }) => lesson.id === id)),
  }),
});

sample({
  clock: additionsPrepared,
  fn: ({ draft, additions }) => ({
    ...draft,
    allocations: [
      ...draft.allocations,
      ...additions.map((candidate) => ({
        lesson: toPaymentLesson(candidate),
        amount: String(candidateRemaining(candidate)),
      })),
    ],
  }),
  target: $editDraft,
});
sample({
  clock: additionsPrepared,
  source: $addedCandidates,
  fn: (added, { additions }) => [
    ...added.filter(({ id }) => !additions.some((candidate) => candidate.id === id)),
    ...additions,
  ],
  target: $addedCandidates,
});
sample({ clock: additionsPrepared, fn: (): EditorStage => "edit", target: $stage });
sample({
  clock: [additionsPrepared, paymentReceiptsModel.receiptDialogClosed],
  target: paymentCandidatesModel.candidatePickerClosed,
});

export const backToEdit = createEvent();
sample({ clock: backToEdit, fn: (): EditorStage => "edit", target: $stage });
sample({ clock: backToEdit, target: paymentCandidatesModel.candidatePickerClosed });
