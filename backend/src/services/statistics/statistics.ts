import type { Prisma } from "@prisma/client";
import { truncateToMinute } from "../../utils/time";
import { summarizeCommissionStatistics } from "../commission";
import { loadPaymentLedger, movementTotals, sumMoney, withPaymentSnapshot } from "../paymentLedger";
import { ACTIVE_STATUSES, DAY_MS } from "./statistics.constants";
import { computeTaxSummary, decimalToNumber, receiptTaxInputs } from "./statistics.helpers";
import type { LessonStatistics, LessonStatisticsInput } from "./statistics.types";

const refundedByLesson = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lesson: Prisma.LessonWhereInput,
  refundedAt?: Prisma.DateTimeFilter
) => {
  const result = await tx.paymentRefundAllocation.aggregate({
    where: {
      refund: { voidedAt: null, refundedAt, receipt: { tutorId } },
      allocation: { lesson: { ...lesson, tutorId, isPaid: true } },
    },
    _sum: { amount: true },
  });
  return decimalToNumber(result._sum.amount);
};

const readStatistics = async (
  tx: Prisma.TransactionClient,
  { userId, where, paymentDateRange, lastMonthRange, now }: LessonStatisticsInput
): Promise<LessonStatistics> => {
  const twentyFourHoursAgo = truncateToMinute(new Date(now.getTime() - DAY_MS));
  const unpaidWhere: Prisma.LessonWhereInput = {
    ...where,
    status: "COMPLETED",
    isPaid: false,
    price: { gt: 0 },
  };

  const paidCompleted: Prisma.LessonWhereInput = { ...where, isPaid: true, status: "COMPLETED" };
  const prepaid: Prisma.LessonWhereInput = {
    tutorId: userId,
    isPaid: true,
    status: { in: [...ACTIVE_STATUSES] },
  };

  const [
    completedLessons,
    cancelledLessons,
    totalLessons,
    grossEarnings,
    lastMonthEarnings,
    upcomingLessons,
    grossPrepaid,
    upcomingIncome,
    trialLessonsCount,
    lostEarnings,
    unpaid,
    unpaidOver24h,
    completedRefunds,
    earlierLessonRefunds,
    prepaidRefunds,
    ledger,
  ] = await Promise.all([
    tx.lesson.count({ where: { ...where, status: "COMPLETED" } }),
    tx.lesson.count({ where: { ...where, status: "CANCELLED" } }),
    tx.lesson.count({ where }),
    tx.lesson.aggregate({
      where: paidCompleted,
      _sum: { receivedAmount: true },
    }),
    tx.lesson.aggregate({
      where: { tutorId: userId, startTime: lastMonthRange, isPaid: true },
      _sum: { receivedAmount: true },
    }),
    tx.lesson.count({
      where: { ...where, status: { in: [...ACTIVE_STATUSES] } },
    }),
    tx.lesson.aggregate({
      where: prepaid,
      _sum: { receivedAmount: true },
    }),
    tx.lesson.aggregate({
      where: { ...where, tutorId: userId, status: { in: [...ACTIVE_STATUSES] } },
      _sum: { price: true },
    }),
    tx.lesson.count({
      where: { ...where, OR: [{ price: 0 }, { price: null }] },
    }),
    tx.lesson.aggregate({
      where: { ...where, status: "CANCELLED", isPaid: false },
      _sum: { price: true },
    }),
    tx.lesson.aggregate({
      where: unpaidWhere,
      _count: { id: true },
      _sum: { price: true },
    }),
    tx.lesson.aggregate({
      where: { ...unpaidWhere, endTime: { lte: twentyFourHoursAgo } },
      _count: { id: true },
      _sum: { price: true },
    }),
    refundedByLesson(tx, userId, paidCompleted, { lte: paymentDateRange.lte }),
    refundedByLesson(
      tx,
      userId,
      {
        status: "COMPLETED",
        startTime: { lt: paymentDateRange.gte },
      },
      paymentDateRange
    ),
    refundedByLesson(tx, userId, prepaid),
    loadPaymentLedger(tx, userId, paymentDateRange),
  ]);

  const { legacy, receipts, refunds, user, commissions } = ledger;
  const movements = movementTotals(
    [
      ...legacy.map((lesson) => decimalToNumber(lesson.receivedAmount)),
      ...receipts.map((receipt) => receipt.amount.toNumber()),
    ],
    refunds.map((refund) => refund.amount.toNumber())
  );
  // Earlier lessons affect earnings on the refund day, but never this period's average.
  const lessonIncome = sumMoney([
    decimalToNumber(grossEarnings._sum.receivedAmount),
    -completedRefunds,
  ]);
  const paidLessonsForTax = user?.taxEnabled
    ? [...legacy, ...receipts.flatMap(receiptTaxInputs)]
    : null;

  return {
    completedLessons,
    cancelledLessons,
    totalLessons,
    upcomingLessons,
    earnings: sumMoney([lessonIncome, -earlierLessonRefunds]),
    averageLessonPrice: completedLessons > 0 ? lessonIncome / completedLessons : 0,
    lastMonthEarnings: decimalToNumber(lastMonthEarnings._sum.receivedAmount),
    lostEarnings: decimalToNumber(lostEarnings._sum.price),
    prepaidIncome: sumMoney([decimalToNumber(grossPrepaid._sum.receivedAmount), -prepaidRefunds]),
    upcomingIncome: decimalToNumber(upcomingIncome._sum.price),
    trialLessonsCount: trialLessonsCount || 0,
    unpaidDebtSum: decimalToNumber(unpaid._sum.price),
    unpaidDebtCount: unpaid._count.id || 0,
    unpaidDebtOver24hSum: decimalToNumber(unpaidOver24h._sum.price),
    unpaidDebtOver24hCount: unpaidOver24h._count.id || 0,
    paymentsInRangeSum: movements.total,
    paymentsInRangeCount: movements.count,
    refundsInRangeSum: movements.refundTotal,
    refundsInRangeCount: movements.refundCount,
    netPaymentsInRangeSum: movements.netTotal,
    ...summarizeCommissionStatistics(commissions, paymentDateRange),
    ...computeTaxSummary(user, paidLessonsForTax, paymentDateRange),
  };
};

export const collectLessonStatistics = (input: LessonStatisticsInput): Promise<LessonStatistics> =>
  withPaymentSnapshot((tx) => readStatistics(tx, input));
