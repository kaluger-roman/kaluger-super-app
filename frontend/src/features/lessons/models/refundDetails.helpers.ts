import { getRefundBalance } from "./paymentRefunds.helpers";
import type {
  RefundDetailsStage,
  RefundPayment,
  RefundTarget,
  SelectedRefund,
  VoidRefundCommand,
  VoidRefundState,
} from "./paymentRefunds.types";

export const selectRefund = (
  source: RefundPayment | null,
  target: RefundTarget | null
): SelectedRefund | null => {
  const record = source?.records.find((item) => item.id === target?.refundId);
  if (!record || !source) return null;
  const shares = new Map(record.allocations.map((item) => [item.allocationId, item.amount]));
  const parts = source.parts.flatMap((part) => {
    const amount = shares.get(part.id);
    return amount === undefined ? [] : [{ ...part, amount }];
  });
  return { ...record, parts };
};

export const availableForDetails = (
  payment: RefundPayment | null,
  selected: SelectedRefund | null,
  stage: RefundDetailsStage
) => {
  if (!payment) return 0;
  const { available } = getRefundBalance(payment);
  const restored = stage === "confirm" || stage === "done" ? (selected?.amount ?? 0) : 0;
  return (Math.round(available * 100) + Math.round(restored * 100)) / 100;
};

export const prepareVoidRefund = (
  { selected, payment, previous, pending, stage }: VoidRefundState,
  requestId: string
): VoidRefundCommand | null => {
  if (!selected || !payment || pending || stage !== "confirm") return null;
  return {
    id: payment.id,
    refundId: selected.id,
    input: {
      requestId: previous ?? requestId,
      expectedRevision: payment.revision,
      confirmed: true,
    },
  };
};
