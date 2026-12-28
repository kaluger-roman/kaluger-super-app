import { combine, createEffect, createEvent, createStore, sample } from "effector";

import { paymentReceiptsApi } from "@shared";

import * as refunds from "./paymentRefunds.model";
import type { RefundDetailsStage, VoidRefundCommand } from "./paymentRefunds.types";
import { availableForDetails, selectRefund, prepareVoidRefund } from "./refundDetails.helpers";
import * as mutation from "./refundMutation.model";

export const $stage = createStore<RefundDetailsStage>("refund");
const $requestId = createStore<string | null>(null);

export const $selected = combine(refunds.$source, refunds.$target, selectRefund);
export const $available = combine(refunds.$source, $selected, $stage, availableForDetails);

export const stageChanged = createEvent<Exclude<RefundDetailsStage, "done">>();
export const recordSelected = createEvent<string>();
export const exclusionConfirmed = createEvent<string>();

export const voidRefundFx = createEffect(({ id, refundId, input }: VoidRefundCommand) =>
  paymentReceiptsApi.voidRefund(id, refundId, input)
);

sample({
  clock: refunds.$source.updates,
  source: refunds.$target,
  fn: (target): RefundDetailsStage =>
    target?.location === "blocked" && !target.refundId ? "payment" : "refund",
  target: $stage,
});
const selection = sample({
  clock: recordSelected,
  source: { payment: refunds.$source, pending: voidRefundFx.pending },
  filter: ({ payment, pending }, id) =>
    !pending && Boolean(payment?.records.some((record) => record.id === id)),
  fn: (_, id) => id,
});
sample({ clock: selection, target: refunds.refundRecordSelected });
sample({ clock: selection, fn: () => "refund" as const, target: stageChanged });
sample({
  clock: stageChanged,
  source: voidRefundFx.pending,
  filter: (pending) => !pending,
  fn: (_, stage) => stage,
  target: $stage,
});
sample({ clock: [refunds.$source.updates, selection], fn: () => null, target: $requestId });

const prepared = sample({
  clock: exclusionConfirmed,
  source: {
    selected: $selected,
    payment: refunds.$source,
    pending: voidRefundFx.pending,
    stage: $stage,
    previous: $requestId,
  },
  fn: prepareVoidRefund,
}).filterMap((command) => command ?? undefined);
sample({ clock: prepared, fn: ({ input }) => input.requestId, target: $requestId });
sample({ clock: prepared, target: voidRefundFx });
sample({
  clock: voidRefundFx.fail,
  source: $requestId,
  filter: (id, { params }) => id === params.input.requestId,
  fn: (_, { error }) => error,
  target: refunds.mutationFailed,
});

const excluded = sample({
  clock: voidRefundFx.done,
  source: $requestId,
  filter: (id, { params }) => id === params.input.requestId,
  fn: (_, { result }) => result,
});
sample({ clock: excluded, fn: () => "done" as const, target: $stage });
sample({ clock: excluded, fn: () => null, target: refunds.$error });
sample({
  clock: voidRefundFx,
  fn: ({ input }) => input.requestId,
  target: mutation.refundMutationStarted,
});
sample({
  clock: voidRefundFx.finally,
  fn: (settlement) => ({
    requestId: settlement.params.input.requestId,
    result: settlement.status === "done" ? settlement.result : undefined,
  }),
  target: mutation.refundMutationSettled,
});
