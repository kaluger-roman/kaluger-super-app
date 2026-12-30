import { formatTime, LESSON_PICKER_STATUS_LABELS, SUBJECT_LABELS, toDateKey } from "@shared";
import type { Lesson, PaymentCandidate, PaymentReceiptAllocation } from "@shared";

import type { PaymentLesson } from "./paymentDistribution.types";
import { lessonBalance } from "./paymentRefunds.helpers";

export const resolvePaymentTaxOverride = (selected: boolean, defaultTaxExempt: boolean) =>
  selected === defaultTaxExempt ? undefined : selected;

export const toAnchorCandidate = (lesson: Lesson): PaymentCandidate => {
  const { received, returned, remaining } = lessonBalance(lesson);
  return {
    id: lesson.id,
    subject: lesson.subject,
    lessonType: lesson.lessonType,
    startTime: lesson.startTime,
    endTime: lesson.endTime,
    status: lesson.status,
    price: lesson.price ?? 0,
    receivedAmount: received,
    refundedAmount: returned,
    remainingAmount: remaining,
    isTaxExempt: Boolean(lesson.isTaxExempt),
    updatedAt: lesson.updatedAt,
  };
};

export const toPaymentLesson = (
  lesson: Pick<PaymentCandidate, "id" | "subject" | "startTime" | "status"> &
    Partial<Pick<PaymentCandidate, "price" | "remainingAmount" | "isTaxExempt">>
): PaymentLesson => ({
  id: lesson.id,
  subject: SUBJECT_LABELS[lesson.subject],
  date: toDateKey(lesson.startTime),
  time: formatTime(lesson.startTime),
  status: LESSON_PICKER_STATUS_LABELS[lesson.status],
  price: lesson.price ?? 0,
  remainingAmount: lesson.remainingAmount ?? lesson.price ?? 0,
  taxMode: lesson.isTaxExempt ? "withoutTax" : "withTax",
});

export const toAllocationLesson = (allocation: PaymentReceiptAllocation): PaymentLesson => ({
  id: allocation.allocationId,
  subject: SUBJECT_LABELS[allocation.subject],
  date: toDateKey(allocation.lessonStartTime),
  time: formatTime(allocation.lessonStartTime),
  status:
    allocation.lessonId === null
      ? "Урок удалён"
      : LESSON_PICKER_STATUS_LABELS[allocation.lessonStatus],
  price: allocation.price,
  taxMode: allocation.isTaxExempt ? "withoutTax" : "withTax",
});

export const formatReceiptDay = (day: string): string => day.split("-").reverse().join(".");
