import type { Prisma } from "@prisma/client";
import type { DateRange } from "../statistics";
import type { PaymentAllocationRow } from "./paymentLedger.types";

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
