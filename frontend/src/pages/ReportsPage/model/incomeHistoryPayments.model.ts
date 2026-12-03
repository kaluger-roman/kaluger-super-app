import { combine, createEvent, createStore, sample } from "effector";

import { userModel } from "@entities";
import { isPaymentDraftComplete, paymentReceiptsModel } from "@features";
import type { PaymentDraft } from "@features";
import { extractAxiosError } from "@shared";

import {
  buildMergePaymentCommand,
  createMergeDraft,
  toggleMergeSource,
} from "./incomeHistoryPayments.helpers";
import type {
  IncomeHistoryMergePreview,
  IncomeHistoryMergeSource,
} from "./incomeHistoryPayments.types";
import * as incomeHistoryReloadModel from "./incomeHistoryReload.model";
import * as statisticsModel from "./statistics.model";

export const $mergeSelection = createStore<IncomeHistoryMergeSource[] | null>(null);
export const $mergePreview = createStore<IncomeHistoryMergePreview | null>(null);
export const $mergeError = createStore<string | null>(null);
export const $mergePending = paymentReceiptsModel.mergeReceiptsFx.pending;
export const $canMerge = combine(
  $mergeSelection,
  $mergePreview,
  $mergePending,
  (selection, preview, pending) =>
    Boolean(!pending && selection && preview && isPaymentDraftComplete(preview.draft))
);

export const mergeSelectionOpened = createEvent();
export const mergeSelectionCancelled = createEvent();
export const mergeEntryToggled = createEvent<IncomeHistoryMergeSource>();
export const mergePreviewOpened = createEvent<string>();
export const mergePreviewClosed = createEvent();
export const mergeDraftChanged = createEvent<PaymentDraft>();
export const mergeConfirmed = createEvent();
export const mergeRefreshRequested = createEvent();

sample({ clock: mergeSelectionOpened, fn: () => [], target: $mergeSelection });
sample({
  clock: mergeEntryToggled,
  source: $mergeSelection,
  filter: (selection): selection is IncomeHistoryMergeSource[] => selection !== null,
  fn: toggleMergeSource,
  target: $mergeSelection,
});

sample({
  clock: mergePreviewOpened,
  source: $mergeSelection,
  fn: (selection, requestId) =>
    selection && selection.length >= 2 ? { requestId, draft: createMergeDraft(selection) } : null,
  target: $mergePreview,
});
sample({
  clock: mergeDraftChanged,
  source: { preview: $mergePreview, pending: $mergePending },
  filter: ({ pending }) => !pending,
  fn: ({ preview }, draft) => (preview ? { ...preview, draft } : null),
  target: $mergePreview,
});

sample({
  clock: mergeConfirmed,
  source: { selection: $mergeSelection, preview: $mergePreview, canMerge: $canMerge },
  filter: ({ canMerge }) => canMerge,
  fn: ({ selection, preview }) => buildMergePaymentCommand(selection!, preview!),
  target: paymentReceiptsModel.mergeReceiptsFx,
});

sample({
  clock: [mergePreviewClosed, mergeConfirmed],
  fn: () => null,
  target: $mergeError,
});
sample({ clock: mergePreviewClosed, fn: () => null, target: $mergePreview });
sample({
  clock: paymentReceiptsModel.mergeReceiptsFx.fail,
  source: $mergePreview,
  filter: (preview, { params }) => preview?.requestId === params.requestId,
  fn: (_, { error }) => extractAxiosError(error, "Не удалось объединить оплаты"),
  target: $mergeError,
});

sample({
  clock: [
    mergeSelectionCancelled,
    mergeRefreshRequested,
    paymentReceiptsModel.mergeReceiptsFx.done,
    statisticsModel.periodApplied,
    statisticsModel.ReportsPageGate.close,
    userModel.logoutUser,
    userModel.tutorSessionCleared,
  ],
  fn: () => null,
  target: [$mergeSelection, $mergePreview, $mergeError],
});
sample({ clock: mergeRefreshRequested, target: incomeHistoryReloadModel.reportsReloadRequested });
