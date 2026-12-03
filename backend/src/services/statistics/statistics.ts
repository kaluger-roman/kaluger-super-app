import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { truncateToMinute } from "../../utils/time";
import { summarizeCommissionStatistics } from "../commission";
import { allocationLesson, loadPaymentLedger, sumMoney } from "../paymentLedger";
import { ACTIVE_STATUSES, DAY_MS } from "./statistics.constants";
import { computeTaxSummary, decimalToNumber } from "./statistics.helpers";
import type { LessonStatistics, LessonStatisticsInput, PaidLessonForTax } from "./statistics.types";

export const collectLessonStatistics = async ({
  userId,
  where,
  paymentDateRange,
  lastMonthRange,
  now,
}: LessonStatisticsInput): Promise<LessonStatistics> => {
  const twentyFourHoursAgo = truncateToMinute(new Date(now.getTime() - DAY_MS));
  const unpaidWhere: Prisma.LessonWhereInput = {
    ...where,
    status: "COMPLETED",
    isPaid: false,
    price: { gt: 0 },
  };

  const [
    completedLessons,
    cancelledLessons,
    totalLessons,
    earnings,
    lastMonthEarnings,
    upcomingLessons,
    prepaidIncome,
    upcomingIncome,
    trialLessonsCount,
    lostEarnings,
    unpaid,
    unpaidOver24h,
    ledger,
  ] = await Promise.all([
    prisma.lesson.count({ where: { ...where, status: "COMPLETED" } }),
    prisma.lesson.count({ where: { ...where, status: "CANCELLED" } }),
    prisma.lesson.count({ where }),
    prisma.lesson.aggregate({
      where: { ...where, isPaid: true, status: "COMPLETED" },
      _sum: { receivedAmount: true },
    }),
    prisma.lesson.aggregate({
      where: { tutorId: userId, startTime: lastMonthRange, isPaid: true },
      _sum: { receivedAmount: true },
    }),
    prisma.lesson.count({
      where: { ...where, status: { in: [...ACTIVE_STATUSES] } },
    }),
    prisma.lesson.aggregate({
      where: {
        tutorId: userId,
        isPaid: true,
        status: { in: [...ACTIVE_STATUSES] },
      },
      _sum: { receivedAmount: true },
    }),
    prisma.lesson.aggregate({
      where: { ...where, tutorId: userId, status: { in: [...ACTIVE_STATUSES] } },
      _sum: { price: true },
    }),
    prisma.lesson.count({
      where: { ...where, OR: [{ price: 0 }, { price: null }] },
    }),
    prisma.lesson.aggregate({
      where: { ...where, status: "CANCELLED", isPaid: false },
      _sum: { price: true },
    }),
    prisma.lesson.aggregate({
      where: unpaidWhere,
      _count: { id: true },
      _sum: { price: true },
    }),
    prisma.lesson.aggregate({
      where: { ...unpaidWhere, endTime: { lte: twentyFourHoursAgo } },
      _count: { id: true },
      _sum: { price: true },
    }),
    loadPaymentLedger(userId, paymentDateRange),
  ]);

  const { legacy, receipts, user, commissions } = ledger;
  const paidLessonsForTax: PaidLessonForTax[] | null = user?.taxEnabled
    ? [
        ...legacy,
        ...receipts.flatMap((receipt) =>
          receipt.allocations.map((allocation) => {
            const lesson = allocationLesson(allocation);
            return {
              receivedAmount: allocation.amount,
              paymentDate: allocation.sourcePaymentDate ?? receipt.receivedAt,
              startTime: lesson.startTime,
              isTaxExempt: lesson.isTaxExempt,
            };
          })
        ),
      ]
    : null;

  return {
    completedLessons,
    cancelledLessons,
    totalLessons,
    upcomingLessons,
    earnings: decimalToNumber(earnings._sum.receivedAmount),
    lastMonthEarnings: decimalToNumber(lastMonthEarnings._sum.receivedAmount),
    lostEarnings: decimalToNumber(lostEarnings._sum.price),
    prepaidIncome: decimalToNumber(prepaidIncome._sum.receivedAmount),
    upcomingIncome: decimalToNumber(upcomingIncome._sum.price),
    trialLessonsCount: trialLessonsCount || 0,
    unpaidDebtSum: decimalToNumber(unpaid._sum.price),
    unpaidDebtCount: unpaid._count.id || 0,
    unpaidDebtOver24hSum: decimalToNumber(unpaidOver24h._sum.price),
    unpaidDebtOver24hCount: unpaidOver24h._count.id || 0,
    paymentsInRangeSum: sumMoney([
      ...legacy.map((lesson) => decimalToNumber(lesson.receivedAmount)),
      ...receipts.map((receipt) => receipt.amount.toNumber()),
    ]),
    paymentsInRangeCount: legacy.length + receipts.length,
    ...summarizeCommissionStatistics(commissions, paymentDateRange),
    ...computeTaxSummary(user, paidLessonsForTax, paymentDateRange),
  };
};
