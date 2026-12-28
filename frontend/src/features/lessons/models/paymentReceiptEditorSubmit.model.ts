import { combine, createStore, sample } from "effector";

import { extractAxiosError } from "@shared";

import { getPaymentKopecks, isPaymentDraftComplete } from "./paymentAmounts.helpers";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import type { PaymentAttempt } from "./paymentAttempt.helpers";
import {
  buildReceiptUpdate,
  canEditReceiptToZero,
  refundEditError,
} from "./paymentReceiptEditor.helpers";
import * as editor from "./paymentReceiptEditor.model";
import * as receipts from "./paymentReceipts.model";

const $attempt = createStore<PaymentAttempt | null>(null);
export const $error = createStore<string | null>(null);

export const $refundError = combine(receipts.$receipt, editor.$editDraft, refundEditError);
export const $allowZero = combine(receipts.$receipt, editor.$editDraft, canEditReceiptToZero);
export const $canEdit = combine(
  receipts.$receipt,
  editor.$editDraft,
  editor.$saving,
  $refundError,
  $allowZero,
  (receipt, draft, pending, invalid, allowZero) =>
    receipt !== null && !pending && !invalid && isPaymentDraftComplete(draft, allowZero)
);
export const $zeroCorrection = combine(
  $canEdit,
  $allowZero,
  editor.$editDraft,
  (canEdit, allowZero, draft) => canEdit && allowZero && getPaymentKopecks(draft.amount) === 0
);
export const $canSplit = combine(
  receipts.$receipt,
  editor.$splitDates,
  editor.$saving,
  (receipt, dates, pending) =>
    Boolean(
      !pending &&
      receipt &&
      !receipt.refunds.length &&
      receipt.allocations.every(({ allocationId }) => dates[allocationId])
    )
);
export const $canVoid = combine(
  receipts.$receipt,
  editor.$confirmedNoMoney,
  editor.$saving,
  (receipt, confirmed, pending) =>
    Boolean(receipt && !receipt.refunds.length && confirmed && !pending)
);

const editPrepared = sample({
  clock: editor.submitReceiptEdit,
  source: {
    receipt: receipts.$receipt,
    draft: editor.$editDraft,
    added: editor.$addedCandidates,
    confirmDate: editor.$confirmDate,
    canSubmit: $canEdit,
    previous: $attempt,
  },
  filter: ({ canSubmit }) => canSubmit,
  fn: ({ receipt, draft, added, confirmDate, previous }, requestId) => {
    const input = buildReceiptUpdate(receipt!, draft, added, confirmDate);
    const attempt = resolvePaymentAttempt(
      { kind: "edit", id: receipt!.id, input },
      previous,
      requestId
    );
    return {
      attempt,
      command: { id: receipt!.id, input: { ...input, requestId: attempt.requestId } },
    };
  },
});

const splitPrepared = sample({
  clock: editor.submitReceiptSplit,
  source: {
    receipt: receipts.$receipt,
    dates: editor.$splitDates,
    canSubmit: $canSplit,
    previous: $attempt,
  },
  filter: ({ canSubmit }) => canSubmit,
  fn: ({ receipt, dates, previous }, requestId) => {
    const input = {
      expectedRevision: receipt!.revision,
      dates: receipt!.allocations.map(({ allocationId }) => ({
        allocationId,
        date: dates[allocationId],
      })),
    };
    const attempt = resolvePaymentAttempt(
      { kind: "split", id: receipt!.id, input },
      previous,
      requestId
    );
    return {
      attempt,
      command: { id: receipt!.id, input: { ...input, requestId: attempt.requestId } },
    };
  },
});

const voidPrepared = sample({
  clock: editor.submitReceiptVoid,
  source: {
    receipt: receipts.$receipt,
    canSubmit: $canVoid,
    previous: $attempt,
  },
  filter: ({ canSubmit }) => canSubmit,
  fn: ({ receipt, previous }, requestId) => {
    const input = { expectedRevision: receipt!.revision, confirmedNoMoney: true as const };
    const attempt = resolvePaymentAttempt(
      { kind: "void", id: receipt!.id, input },
      previous,
      requestId
    );
    return {
      attempt,
      command: { id: receipt!.id, input: { ...input, requestId: attempt.requestId } },
    };
  },
});

sample({
  clock: [editPrepared, splitPrepared, voidPrepared],
  fn: ({ attempt }) => attempt,
  target: $attempt,
});
sample({ clock: editPrepared, fn: ({ command }) => command, target: receipts.updateReceiptFx });
sample({ clock: splitPrepared, fn: ({ command }) => command, target: receipts.splitReceiptFx });
sample({ clock: voidPrepared, fn: ({ command }) => command, target: receipts.voidReceiptFx });

sample({
  clock: [receipts.updateReceiptFx.done, receipts.splitReceiptFx.done, receipts.voidReceiptFx.done],
  source: $attempt,
  filter: (attempt, { params }) => attempt?.requestId === params.input.requestId,
  target: receipts.receiptDialogClosed,
});

sample({
  clock: [receipts.updateReceiptFx.fail, receipts.splitReceiptFx.fail, receipts.voidReceiptFx.fail],
  source: $attempt,
  filter: (attempt, { params }) => attempt?.requestId === params.input.requestId,
  fn: (_, { error }) => extractAxiosError(error, "Не удалось выполнить действие с поступлением"),
  target: $error,
});
sample({
  clock: [receipts.receiptDialogOpened, receipts.receiptDialogClosed],
  fn: () => null,
  target: [$attempt, $error],
});
sample({
  clock: [
    editPrepared,
    splitPrepared,
    voidPrepared,
    editor.editorStageChanged,
    editor.editDraftChanged,
    editor.dateConfirmationChanged,
  ],
  fn: () => null,
  target: $error,
});
