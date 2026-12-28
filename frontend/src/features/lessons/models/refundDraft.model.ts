import { combine, createEffect, createEvent, createStore, sample } from "effector";

import { paymentReceiptsApi } from "@shared";
import type { CreatePaymentRefundDto } from "@shared";

import type { PaymentAttempt } from "./paymentAttempt.helpers";
import * as refunds from "./paymentRefunds.model";
import type { RefundDraft, RefundShareChange } from "./paymentRefunds.types";
import {
  fullBalance,
  initialDraft,
  prepareRefundSubmission,
  refundConfirmation,
  updateRefundShare,
  validateRefund,
} from "./refundDraft.helpers";
import * as mutation from "./refundMutation.model";

export const $draft = createStore<RefundDraft | null>(null);
const $attempt = createStore<PaymentAttempt | null>(null);
export const $validation = combine(refunds.$source, refunds.$target, $draft, validateRefund);

export const amountChanged = createEvent<string>();
export const dayChanged = createEvent<string>();
export const shareChanged = createEvent<RefundShareChange>();
export const allocationOpened = createEvent();
export const fullBalanceSelected = createEvent();
export const refundSubmitted = createEvent<string>();
const changed = createEvent<Partial<RefundDraft>>();

export const createRefundFx = createEffect((input: CreatePaymentRefundDto) =>
  paymentReceiptsApi.createRefund(input)
);

sample({
  clock: refunds.$source.updates,
  source: refunds.$target,
  fn: (target, payment) =>
    target && payment && target.location !== "details" && target.location !== "blocked"
      ? initialDraft(payment, target)
      : null,
  target: $draft,
});
sample({ clock: refunds.$source.updates, fn: () => null, target: $attempt });
sample({ clock: amountChanged, fn: (amount) => ({ amount }), target: changed });
sample({ clock: dayChanged, fn: (day) => ({ day }), target: changed });
sample({
  clock: shareChanged,
  source: $draft,
  filter: Boolean,
  fn: updateRefundShare,
  target: changed,
});
sample({
  clock: allocationOpened,
  source: $validation,
  filter: Boolean,
  fn: (validation) => ({ shares: validation.shares, distribute: true }),
  target: changed,
});
sample({
  clock: fullBalanceSelected,
  source: refunds.$source,
  filter: Boolean,
  fn: fullBalance,
  target: changed,
});
sample({
  clock: changed,
  source: { draft: $draft, pending: createRefundFx.pending },
  fn: ({ draft, pending }, patch) => (draft && !pending ? { ...draft, ...patch } : draft),
  target: $draft,
});

const prepared = sample({
  clock: refundSubmitted,
  source: {
    payment: refunds.$source,
    target: refunds.$target,
    draft: $draft,
    validation: $validation,
    previous: $attempt,
    pending: createRefundFx.pending,
  },
  fn: prepareRefundSubmission,
}).filterMap((command) => command ?? undefined);
sample({ clock: prepared, fn: ({ attempt }) => attempt, target: $attempt });
sample({ clock: prepared, fn: ({ command }) => command, target: createRefundFx });

sample({
  clock: createRefundFx.fail,
  source: $attempt,
  filter: (attempt, { params }) => attempt?.requestId === params.requestId,
  fn: (_, { error }) => error,
  target: refunds.mutationFailed,
});

const saved = sample({
  clock: createRefundFx.done,
  source: { attempt: $attempt, target: refunds.$target, payment: refunds.$source },
  fn: refundConfirmation,
}).filterMap((saved) => saved ?? undefined);
sample({ clock: saved, target: refunds.$confirmation });
sample({ clock: saved, target: refunds.refundClosed });

sample({
  clock: createRefundFx,
  fn: ({ requestId }) => requestId,
  target: mutation.refundMutationStarted,
});
sample({
  clock: createRefundFx.finally,
  fn: (settlement) => ({
    requestId: settlement.params.requestId,
    result: settlement.status === "done" ? settlement.result : undefined,
  }),
  target: mutation.refundMutationSettled,
});
