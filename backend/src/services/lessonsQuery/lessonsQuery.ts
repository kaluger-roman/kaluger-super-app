import type { Prisma } from "@prisma/client";
import { tryAttachCommissionToLessons } from "../commission";
import { withPaymentSnapshot } from "../paymentLedger";
import { loadUnderpaidLessonIds } from "../paymentReceipts";
import { LESSON_STUDENT_INCLUDE } from "./lessonsQuery.constants";
import { LESSON_PAYMENT_INCLUDE, toLessonPaymentView } from "./lessonPaymentView";
import type { LessonsPageOptions, PaymentDateRange, PaymentsSummary } from "./lessonsQuery.types";

const summarizePayments = async (
  tx: Prisma.TransactionClient,
  where: Prisma.LessonWhereInput,
  range: PaymentDateRange
): Promise<PaymentsSummary> => {
  const [legacy, shares] = await Promise.all([
    tx.lesson.aggregate({
      where: {
        AND: [where, { paymentAllocations: { none: {} }, isPaid: true, receivedAmount: { gt: 0 } }],
      },
      _sum: { receivedAmount: true },
      _count: { id: true },
    }),
    tx.paymentAllocation.groupBy({
      by: ["lessonId"],
      where: {
        lesson: { is: where },
        hasPaymentDate: true,
        receipt: { receivedAt: range },
      },
      _sum: { amount: true },
    }),
  ]);

  const kopecks =
    (legacy._sum.receivedAmount?.times(100).toNumber() ?? 0) +
    shares.reduce((sum, item) => sum + (item._sum.amount?.times(100).toNumber() ?? 0), 0);
  return { sum: kopecks / 100, count: legacy._count.id + shares.length };
};

export const fetchLessonsPage = async (
  where: Prisma.LessonWhereInput,
  { tutorId, orderAsc, pagination, onlyUnpaid, paymentDateRange }: LessonsPageOptions
) => {
  const [lessons, total, paymentsSummary] = await withPaymentSnapshot(async (tx) => {
    const filteredWhere = onlyUnpaid
      ? {
          AND: [
            where,
            {
              id: {
                in: await loadUnderpaidLessonIds(
                  tx,
                  tutorId,
                  typeof where.studentId === "string" ? where.studentId : undefined
                ),
              },
            },
          ],
        }
      : where;
    const order = orderAsc ? "asc" : "desc";
    return Promise.all([
      tx.lesson.findMany({
        where: filteredWhere,
        include: { ...LESSON_STUDENT_INCLUDE, ...LESSON_PAYMENT_INCLUDE },
        orderBy: [{ startTime: order }, { id: order }],
        ...(pagination ? { skip: pagination.skip, take: pagination.limit } : {}),
      }),
      tx.lesson.count({ where: filteredWhere }),
      paymentDateRange
        ? summarizePayments(tx, filteredWhere, paymentDateRange)
        : Promise.resolve(null),
    ]);
  });

  return {
    lessons: await tryAttachCommissionToLessons(tutorId, lessons.map(toLessonPaymentView)),
    total,
    paymentsSummary,
  };
};
