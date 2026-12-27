import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { loadStudentAllocations } from "../commission";
import type { DateRange } from "../statistics";
import {
  LEGACY_PAYMENT_SELECT,
  PAYMENT_RECEIPT_SELECT,
  PAYMENT_REFUND_SELECT,
  TAX_USER_SELECT,
} from "./paymentLedger.constants";
import { paidInRangeWhere } from "./paymentLedger.helpers";
import type { PaymentContext } from "./paymentLedger.types";

const paymentContext = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentIds?: string[]
): Promise<PaymentContext> => {
  const [user, commissions] = await Promise.all([
    tx.user.findUnique({ where: { id: tutorId }, select: TAX_USER_SELECT }),
    loadStudentAllocations(tutorId, studentIds, tx),
  ]);

  return { user, commissions };
};

// An operation can turn several standalone payments into a receipt while the
// report is loading. Read both sides and their breakdowns from one snapshot.
export const withPaymentSnapshot = <T>(read: (tx: Prisma.TransactionClient) => Promise<T>) =>
  prisma.$transaction(read, { isolationLevel: "RepeatableRead" });

export const loadPaymentLedger = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  range: DateRange
) => {
  const [legacy, receipts, refunds, context] = await Promise.all([
    tx.lesson.findMany({
      where: paidInRangeWhere(tutorId, range),
      select: LEGACY_PAYMENT_SELECT,
    }),
    tx.paymentReceipt.findMany({
      where: { tutorId, receivedAt: range },
      select: PAYMENT_RECEIPT_SELECT,
    }),
    // Cash movements follow the refund day, even for receipts outside this period.
    tx.paymentRefund.findMany({
      where: { receipt: { tutorId }, refundedAt: range, voidedAt: null },
      select: PAYMENT_REFUND_SELECT,
    }),
    paymentContext(tx, tutorId),
  ]);
  return { legacy, receipts, refunds, ...context };
};

export const loadReceiptDetails = (tutorId: string, id: string) =>
  withPaymentSnapshot(async (tx) => {
    const receipt = await tx.paymentReceipt.findUnique({
      where: { id, tutorId },
      select: PAYMENT_RECEIPT_SELECT,
    });
    if (!receipt) return null;

    return {
      receipt,
      ...(await paymentContext(tx, tutorId, receipt.studentId ? [receipt.studentId] : [])),
    };
  });
