import { combine, createEvent, createStore, sample } from "effector";

import { toReceivedAmountInput, validateReceivedAmount } from "../../models";

export const confirmDialogOpened = createEvent<{
  isPaid: boolean;
  price?: number;
  lessonId?: string;
  expectedPaymentUpdatedAt?: string;
}>();
export const confirmDialogClosed = createEvent();
export const receivedAmountChanged = createEvent<string>();

export const $isOpen = createStore<boolean>(false);
export const $pendingStatus = createStore<boolean | null>(null);
export const $pendingVersion = createStore<string | null>(null);
export const $pendingLessonId = createStore<string | null>(null);
export const $receivedAmountInput = createStore<string>("");

export const $receivedAmountError = combine(
  $pendingStatus,
  $receivedAmountInput,
  (pendingStatus, input) => (pendingStatus === true ? validateReceivedAmount(input) : null)
);

sample({
  clock: confirmDialogOpened,
  fn: () => true,
  target: $isOpen,
});

sample({
  clock: confirmDialogOpened,
  fn: ({ isPaid }) => isPaid,
  target: $pendingStatus,
});

sample({
  clock: confirmDialogOpened,
  fn: ({ lessonId }) => lessonId ?? null,
  target: $pendingLessonId,
});
sample({
  clock: confirmDialogOpened,
  fn: ({ expectedPaymentUpdatedAt }) => expectedPaymentUpdatedAt ?? null,
  target: $pendingVersion,
});
sample({
  clock: confirmDialogOpened,
  fn: ({ price }) => toReceivedAmountInput(price),
  target: $receivedAmountInput,
});

sample({
  clock: receivedAmountChanged,
  target: $receivedAmountInput,
});

sample({
  clock: confirmDialogClosed,
  fn: () => false,
  target: $isOpen,
});

sample({
  clock: confirmDialogClosed,
  fn: () => null,
  target: [$pendingStatus, $pendingVersion, $pendingLessonId],
});

sample({
  clock: confirmDialogClosed,
  fn: () => "",
  target: $receivedAmountInput,
});
