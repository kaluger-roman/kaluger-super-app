import { createEvent, createStore, sample } from "effector";

import { userModel } from "@entities";

import * as receipts from "./paymentReceipts.model";
import type { RefundMutationSettlement } from "./paymentRefunds.types";

// Requests outlive the payment dialog, but they must never publish an update in another session.
const $pendingRequests = createStore<string[]>([]);
export const refundMutationStarted = createEvent<string>();
export const refundMutationSettled = createEvent<RefundMutationSettlement>();

sample({
  clock: refundMutationStarted,
  source: $pendingRequests,
  fn: (pending, requestId) => [...pending, requestId],
  target: $pendingRequests,
});
sample({
  clock: [userModel.logoutUser, userModel.tutorSessionCleared],
  fn: () => [],
  target: $pendingRequests,
});
const finished = sample({
  clock: refundMutationSettled,
  source: $pendingRequests,
  filter: (pending, { requestId }) => pending.includes(requestId),
  fn: (_, settlement) => settlement,
});
sample({
  clock: finished,
  source: $pendingRequests,
  fn: (pending, { requestId }) => pending.filter((id) => id !== requestId),
  target: $pendingRequests,
});
const succeeded = finished.filterMap(({ result }) => result);
sample({ clock: succeeded, target: receipts.receiptMutationSucceeded });
sample({
  clock: succeeded,
  source: receipts.$receiptId,
  filter: (id, result) => id === result.receiptId,
  target: receipts.receiptReloadRequested,
});
