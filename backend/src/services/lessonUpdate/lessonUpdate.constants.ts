import { LESSON_PAYMENT_INCLUDE } from "../lessonsQuery";

export const CANCELLATION_INCLUDE = {
  paymentAllocation: {
    select: {
      ...LESSON_PAYMENT_INCLUDE.paymentAllocation.select,
      id: true,
      amount: true,
      receipt: {
        select: { refundRevision: true, updatedAt: true, isStandalone: true, studentId: true },
      },
    },
  },
} as const;

export const UPDATED_LESSON_INCLUDE = {
  student: {
    select: {
      id: true,
      name: true,
      taxRule: true,
      taxRuleRevision: true,
      studentUser: { select: { id: true } },
    },
  },
  ...CANCELLATION_INCLUDE,
} as const;
