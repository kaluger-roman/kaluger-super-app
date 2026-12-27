import type { Prisma } from "@prisma/client";
import { tryAttachCommissionToLessons } from "../commission";
import { withPaymentSnapshot } from "../paymentLedger";
import { LESSON_STUDENT_INCLUDE } from "./lessonsQuery.constants";
import { LESSON_PAYMENT_INCLUDE, toLessonPaymentView } from "./lessonPaymentView";
import type { LessonsPageOptions, PaymentsSummary } from "./lessonsQuery.types";

export const fetchLessonsPage = async (
  where: Prisma.LessonWhereInput,
  { tutorId, orderAsc, pagination, withPaymentsSummary }: LessonsPageOptions
) => {
  const [lessons, total, paymentsAggregate] = await withPaymentSnapshot((tx) =>
    Promise.all([
      tx.lesson.findMany({
        where,
        include: { ...LESSON_STUDENT_INCLUDE, ...LESSON_PAYMENT_INCLUDE },
        orderBy: { startTime: orderAsc ? "asc" : "desc" },
        ...(pagination ? { skip: pagination.skip, take: pagination.limit } : {}),
      }),
      tx.lesson.count({ where }),
      withPaymentsSummary
        ? tx.lesson.aggregate({
            where: { ...where, isPaid: true, receivedAmount: { gt: 0 } },
            _sum: { receivedAmount: true },
            _count: { id: true },
          })
        : Promise.resolve(null),
    ])
  );

  const paymentsSummary: PaymentsSummary | null = paymentsAggregate
    ? {
        sum: paymentsAggregate._sum.receivedAmount?.toNumber() ?? 0,
        count: paymentsAggregate._count.id || 0,
      }
    : null;

  return {
    lessons: await tryAttachCommissionToLessons(tutorId, lessons.map(toLessonPaymentView)),
    total,
    paymentsSummary,
  };
};
