import type { CreatePaymentRefund, VoidPaymentRefund } from "../../types";

export type RefundOperation =
  | { kind: "refund"; payload: CreatePaymentRefund }
  | { kind: "void-refund"; receiptId: string; refundId: string; payload: VoidPaymentRefund };
