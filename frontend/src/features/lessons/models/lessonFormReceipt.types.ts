import type { CreatePaymentReceiptDto, Lesson, UpdateLessonDto } from "@shared";

import type { PaymentAttempt } from "./paymentAttempt.helpers";

export type SaveLessonWithReceipt = {
  lesson: Lesson;
  data: UpdateLessonDto;
  paymentReceipt: CreatePaymentReceiptDto;
};

export type LessonPaymentAttempt = PaymentAttempt & { sequence: number };
