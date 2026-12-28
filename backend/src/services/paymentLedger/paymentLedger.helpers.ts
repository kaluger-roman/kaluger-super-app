import type { Prisma } from "@prisma/client";
import type { DateRange } from "../statistics";
import type { PaymentAllocationRow, PaymentReceiptRow } from "./paymentLedger.types";

// Standalone payments are still stored on the lesson. A linked lesson has the
// same payment fields for scheduling, but its receipt owns the money in reports.
export const paidInRangeWhere = (tutorId: string, range: DateRange): Prisma.LessonWhereInput => ({
  tutorId,
  isPaid: true,
  receivedAmount: { gt: 0 },
  paymentAllocation: null,
  OR: [{ paymentDate: range }, { paymentDate: null, startTime: range }],
});

export const sumMoney = (amounts: number[]): number =>
  amounts.reduce((kopecks, amount) => kopecks + Math.round(amount * 100), 0) / 100;

export const allocationLesson = (allocation: PaymentAllocationRow) =>
  allocation.lesson ?? allocation;

export const paymentBalances = (receipt: PaymentReceiptRow) => {
  const refundedByAllocation = new Map<string, Prisma.Decimal>();
  for (const refund of receipt.refunds) {
    for (const { allocationId, amount } of refund.allocations) {
      refundedByAllocation.set(
        allocationId,
        amount.plus(refundedByAllocation.get(allocationId) ?? 0)
      );
    }
  }

  return receipt.allocations.map((allocation) => {
    const refunded = refundedByAllocation.get(allocation.id);
    return {
      allocation,
      refundedAmount: refunded?.toNumber() ?? 0,
      balance: allocation.amount.minus(refunded ?? 0),
    };
  });
};

export const movementTotals = (payments: number[], refunds: number[]) => {
  const total = sumMoney(payments);
  const refundTotal = sumMoney(refunds);
  return {
    count: payments.length,
    total,
    refundCount: refunds.length,
    refundTotal,
    netTotal: sumMoney([total, -refundTotal]),
  };
};
