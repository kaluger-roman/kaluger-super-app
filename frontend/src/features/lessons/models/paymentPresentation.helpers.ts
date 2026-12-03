import { formatTime, SUBJECT_LABELS, toDateKey } from "@shared";
import type { Lesson, PaymentCandidate, PaymentReceiptAllocation } from "@shared";

import type { PaymentLesson } from "./paymentDistribution.types";

const statusNames: Record<Lesson["status"], string> = {
  SCHEDULED: "Запланирован",
  COMPLETED: "Проведён",
  CANCELLED: "Отменён",
  RESCHEDULED: "Перенесён",
  IN_PROGRESS: "Идёт",
};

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

export const toPaymentLesson = (lesson: PaymentCandidate): PaymentLesson => ({
  id: lesson.id,
  subject: SUBJECT_LABELS[lesson.subject],
  date: toDateKey(lesson.startTime),
  time: formatTime(lesson.startTime),
  status: statusNames[lesson.status],
  price: lesson.price,
});

export const toAllocationLesson = (allocation: PaymentReceiptAllocation): PaymentLesson => ({
  id: allocation.allocationId,
  subject: SUBJECT_LABELS[allocation.subject],
  date: toDateKey(allocation.lessonStartTime),
  time: formatTime(allocation.lessonStartTime),
  status: allocation.lessonId === null ? "Урок удалён" : statusNames[allocation.lessonStatus],
  price: allocation.price,
});

export const formatReceiptDay = (day: string): string => day.split("-").reverse().join(".");
