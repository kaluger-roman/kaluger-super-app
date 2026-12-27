import type { Prisma } from "@prisma/client";
import type { StudentCommissionAllocation } from "../commission";
import type {
  LEGACY_PAYMENT_SELECT,
  PAYMENT_RECEIPT_SELECT,
  PAYMENT_REFUND_SELECT,
  TAX_USER_SELECT,
} from "./paymentLedger.constants";

export type LegacyPaymentRow = Prisma.LessonGetPayload<{ select: typeof LEGACY_PAYMENT_SELECT }>;

export type PaymentReceiptRow = Prisma.PaymentReceiptGetPayload<{
  select: typeof PAYMENT_RECEIPT_SELECT;
}>;

export type PaymentRefundRow = Prisma.PaymentRefundGetPayload<{
  select: typeof PAYMENT_REFUND_SELECT;
}>;

export type PaymentAllocationRow = PaymentReceiptRow["allocations"][number];

export type PaymentContext = {
  user: Prisma.UserGetPayload<{ select: typeof TAX_USER_SELECT }> | null;
  commissions: StudentCommissionAllocation[];
};
