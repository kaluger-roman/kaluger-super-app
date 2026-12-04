import { formatTime, LESSON_PICKER_STATUS_LABELS, SUBJECT_LABELS, toDateKey } from "@shared";
import type { Lesson, PaymentCandidate, PaymentReceiptAllocation } from "@shared";

import type { PaymentLesson } from "./paymentDistribution.types";

export const toAnchorCandidate = (lesson: Lesson): PaymentCandidate => ({
  id: lesson.id,
  subject: lesson.subject,
  lessonType: lesson.lessonType,
  startTime: lesson.startTime,
  endTime: lesson.endTime,
  status: lesson.status,
  price: lesson.price ?? 0,
  updatedAt: lesson.updatedAt,
});

export const toPaymentLesson = (
  lesson: Pick<PaymentCandidate, "id" | "subject" | "startTime" | "status"> &
    Partial<Pick<PaymentCandidate, "price">>
): PaymentLesson => ({
  id: lesson.id,
  subject: SUBJECT_LABELS[lesson.subject],
  date: toDateKey(lesson.startTime),
  time: formatTime(lesson.startTime),
  status: LESSON_PICKER_STATUS_LABELS[lesson.status],
  price: lesson.price ?? 0,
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
  ...(allocation.tax && {
    taxMode: allocation.tax.kind === "EXEMPT" ? "withoutTax" : "withTax",
  }),
});

export const formatReceiptDay = (day: string): string => day.split("-").reverse().join(".");
