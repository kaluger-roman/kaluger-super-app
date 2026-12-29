import type { Prisma } from "@prisma/client";

export const PAYMENT_CANDIDATE_PAGE_SIZE = 10;
export const MAX_ALLOCATION_KOPECKS = 9_999_999_999;
export const MAX_RECEIPT_KOPECKS = 999_999_999_999;

export const PAYMENT_ALLOCATIONS_INCLUDE = {
  paymentAllocations: {
    select: {
      id: true,
      receiptId: true,
      amount: true,
      hasPaymentDate: true,
      isTaxExempt: true,
      taxIndependent: true,
      receipt: {
        select: {
          receivedAt: true,
          updatedAt: true,
          refundRevision: true,
          isStandalone: true,
          studentId: true,
        },
      },
      refundAllocations: {
        where: { refund: { voidedAt: null } },
        select: { amount: true },
      },
    },
    orderBy: { id: "asc" },
  },
} as const satisfies Prisma.LessonInclude;

export const RECEIPT_INCLUDE = {
  allocations: {
    include: {
      lesson: true,
      refundAllocations: {
        where: { refund: { voidedAt: null } },
        include: { refund: { select: { refundedAt: true } } },
      },
    },
    orderBy: { id: "asc" },
  },
} as const satisfies Prisma.PaymentReceiptInclude;

export const RECEIPT_NOT_FOUND = "Поступление не найдено";
export const LESSON_NOT_FOUND = "Урок не найден";
export const STUDENT_NOT_FOUND = "Ученик не найден";
export const PAYMENT_CONFLICT = "Данные об оплате изменились. Обновите данные и повторите действие";
export const LINKED_PAYMENT_CONFLICT = "Оплата связана с поступлением. Измените её в поступлении";
