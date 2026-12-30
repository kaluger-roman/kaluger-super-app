import { createEffect, createEvent, createStore, sample } from "effector";

import { lessonModel, studentModel, userModel } from "@entities";
import { extractAxiosError, paymentReceiptsApi } from "@shared";
import type {
  CreatePaymentReceiptDto,
  Lesson,
  MergePaymentReceiptDto,
  PaymentReceipt,
  SplitPaymentReceiptDto,
  UpdatePaymentReceiptDto,
  VoidPaymentReceiptDto,
} from "@shared";

import { isPaymentReceiptConflict } from "./paymentReceiptEditor.helpers";

type ReceiptRequest = { id: string; version: number };

export const $receiptId = createStore<string | null>(null);
export const $receipt = createStore<PaymentReceipt | null>(null);
export const $receiptError = createStore<string | null>(null);
const $receiptRequestVersion = createStore(0);

export const recordDialogOpened = createEvent();
export const receiptDialogOpened = createEvent<string>();
export const receiptDialogClosed = createEvent();
export const receiptReloadRequested = createEvent();
export const receiptMutationSucceeded = createEvent<{ affectedLessonIds: string[] }>();
export const receiptDataRefreshRequested = createEvent<{ affectedLessonIds: string[] }>();
export const receiptLessonRefreshRequested = createEvent<string>();
export const receiptLessonRefreshed = createEvent<Lesson>();

export const loadReceiptFx = createEffect(({ id }: ReceiptRequest) =>
  paymentReceiptsApi.getById(id)
);
export const createReceiptFx = createEffect((input: CreatePaymentReceiptDto) =>
  paymentReceiptsApi.create(input)
);
export const mergeReceiptsFx = createEffect((input: MergePaymentReceiptDto) =>
  paymentReceiptsApi.merge(input)
);
export const updateReceiptFx = createEffect(
  ({ id, input }: { id: string; input: UpdatePaymentReceiptDto }) =>
    paymentReceiptsApi.update(id, input)
);
export const splitReceiptFx = createEffect(
  ({ id, input }: { id: string; input: SplitPaymentReceiptDto }) =>
    paymentReceiptsApi.split(id, input)
);
export const voidReceiptFx = createEffect(
  ({ id, input }: { id: string; input: VoidPaymentReceiptDto }) =>
    paymentReceiptsApi.voidReceipt(id, input)
);

const receiptRequestBuilt = sample({
  clock: receiptDialogOpened,
  source: $receiptRequestVersion,
  fn: (version, id): ReceiptRequest => ({ id, version: version + 1 }),
});

sample({ clock: receiptRequestBuilt, fn: ({ id }) => id, target: $receiptId });
sample({
  clock: receiptRequestBuilt,
  fn: ({ version }) => version,
  target: $receiptRequestVersion,
});
sample({ clock: receiptRequestBuilt, target: loadReceiptFx });
sample({ clock: receiptDialogOpened, fn: () => null, target: [$receipt, $receiptError] });

sample({
  clock: receiptReloadRequested,
  source: $receiptId,
  filter: Boolean,
  target: receiptDialogOpened,
});

const receiptLessonTaxUpdated = sample({
  clock: lessonModel.updateLessonFx.done,
  filter: ({ params }) => params.data.taxChoice !== undefined,
  fn: ({ result }) => [result.id],
});

const studentLessonsTaxUpdated = studentModel.studentTaxRuleConfirmed.filterMap(
  ({ changedLessonIds }) => (changedLessonIds.length ? changedLessonIds : undefined)
);

sample({
  clock: [receiptLessonTaxUpdated, studentLessonsTaxUpdated],
  source: { receipt: $receipt, id: $receiptId },
  filter: ({ id, receipt }, changedIds) =>
    id !== null &&
    (!receipt ||
      receipt.allocations.some(
        ({ lessonId }) => lessonId !== null && changedIds.includes(lessonId)
      )),
  target: receiptReloadRequested,
});

sample({
  clock: loadReceiptFx.done,
  source: $receiptRequestVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, { result }) => result,
  target: $receipt,
});

sample({
  clock: loadReceiptFx.fail,
  source: $receiptRequestVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, { error }) => extractAxiosError(error, "Не удалось открыть поступление"),
  target: $receiptError,
});

sample({
  clock: [
    createReceiptFx.doneData,
    mergeReceiptsFx.doneData,
    updateReceiptFx.doneData,
    splitReceiptFx.doneData,
    voidReceiptFx.doneData,
  ],
  target: receiptMutationSucceeded,
});

sample({ clock: receiptMutationSucceeded, target: receiptDataRefreshRequested });
sample({
  clock: lessonModel.updateLessonFx.fail,
  filter: ({ params, error }) =>
    (params.data.isPaid === false || params.data.expectedPaymentUpdatedAt !== undefined) &&
    isPaymentReceiptConflict(error),
  fn: ({ params }) => ({ affectedLessonIds: [params.id] }),
  target: receiptDataRefreshRequested,
});
const receiptReset = [receiptDialogClosed, userModel.logoutUser, userModel.tutorSessionCleared];

sample({ clock: receiptReset, fn: () => null, target: [$receipt, $receiptId, $receiptError] });
sample({
  clock: receiptReset,
  source: $receiptRequestVersion,
  fn: (version) => version + 1,
  target: $receiptRequestVersion,
});
