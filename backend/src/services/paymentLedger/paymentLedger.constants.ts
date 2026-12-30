import type { Prisma } from "@prisma/client";

const LESSON_FIELDS = {
  subject: true,
  lessonType: true,
  startTime: true,
  endTime: true,
  status: true,
  price: true,
  isTaxExempt: true,
} as const satisfies Prisma.LessonSelect;

const STUDENT_FIELDS = { name: true, archived: true } as const satisfies Prisma.StudentSelect;

export const LEGACY_PAYMENT_SELECT = {
  ...LESSON_FIELDS,
  id: true,
  studentId: true,
  student: { select: STUDENT_FIELDS },
  prospectName: true,
  receivedAmount: true,
  paymentDate: true,
  updatedAt: true,
} as const satisfies Prisma.LessonSelect;

export const PAYMENT_RECEIPT_SELECT = {
  id: true,
  studentId: true,
  student: { select: STUDENT_FIELDS },
  prospectName: true,
  receivedAt: true,
  amount: true,
  updatedAt: true,
  refundRevision: true,
  isStandalone: true,
  refunds: {
    where: { voidedAt: null },
    orderBy: [{ refundedAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      refundedAt: true,
      amount: true,
      allocations: {
        select: { allocationId: true, amount: true },
        orderBy: { allocationId: "asc" },
      },
    },
  },
  allocations: {
    select: {
      ...LESSON_FIELDS,
      id: true,
      lessonId: true,
      amount: true,
      sourcePaymentDate: true,
      hasPaymentDate: true,
      taxIndependent: true,
      deletedCommissionCredit: true,
      deletedLessonPaymentCount: true,
      lesson: {
        select: {
          ...LESSON_FIELDS,
          updatedAt: true,
          _count: { select: { paymentAllocations: true } },
        },
      },
    },
  },
} as const satisfies Prisma.PaymentReceiptSelect;

export const PAYMENT_REFUND_SELECT = {
  id: true,
  receiptId: true,
  refundedAt: true,
  amount: true,
  receipt: {
    select: {
      studentId: true,
      student: { select: { name: true } },
      prospectName: true,
    },
  },
} as const satisfies Prisma.PaymentRefundSelect;

export const TAX_USER_SELECT = {
  taxEnabled: true,
  taxRatePeriods: {
    orderBy: { startDate: "asc" },
    select: { id: true, startDate: true, rate: true },
  },
} as const satisfies Prisma.UserSelect;
