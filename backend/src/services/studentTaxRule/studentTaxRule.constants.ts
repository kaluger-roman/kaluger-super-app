import type { Prisma } from "@prisma/client";

export const TAX_RULE_LESSON_BATCH_SIZE = 1000;

export const TAX_RULE_STUDENT_SELECT = {
  taxRule: true,
  taxRuleRevision: true,
} as const satisfies Prisma.StudentSelect;

export const TAX_RULE_LESSON_SELECT = {
  id: true,
  tutorId: true,
  studentId: true,
  subject: true,
  lessonType: true,
  startTime: true,
  endTime: true,
  status: true,
  updatedAt: true,
  isTaxExempt: true,
  taxSource: true,
  isPaid: true,
  paymentDate: true,
  receivedAmount: true,
  paymentAllocations: {
    orderBy: [{ receipt: { receivedAt: "asc" } }, { id: "asc" }],
    select: {
      id: true,
      amount: true,
      sourcePaymentDate: true,
      hasPaymentDate: true,
      isTaxExempt: true,
      taxIndependent: true,
      receipt: {
        select: {
          id: true,
          isStandalone: true,
          tutorId: true,
          studentId: true,
          amount: true,
          receivedAt: true,
        },
      },
    },
  },
} as const satisfies Prisma.LessonSelect;
