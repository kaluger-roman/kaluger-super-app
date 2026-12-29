import type { Lesson, Prisma } from "@prisma/client";
import type {
  CreatePaymentReceipt,
  PaymentReceiptResult,
  RefundCancellation,
  ShiftResult,
  UpdateLessonDto,
} from "../../types";
import type { ShiftPreview } from "../recurringHelpers";
import type { UPDATED_LESSON_INCLUDE } from "./lessonUpdate.constants";

export type LessonUpdateData = Prisma.LessonUncheckedUpdateInput;

export type UpdatedLesson = Prisma.LessonGetPayload<{ include: typeof UPDATED_LESSON_INCLUDE }>;

export type PreparedLessonUpdate = {
  dataToUpdate: LessonUpdateData;
  start: Date;
  end: Date;
};

export type ApplyLessonUpdateParams = {
  id: string;
  userId: string;
  updateData: UpdateLessonDto;
  paymentReceipt?: CreatePaymentReceipt;
  refundCancellation?: RefundCancellation;
  timezone?: string;
};

export type LessonUpdateResult = {
  existingLesson: Lesson;
  lesson: UpdatedLesson;
  result?: ShiftResult;
  plannedShift?: ShiftPreview;
  paymentReceipt?: PaymentReceiptResult;
  replayed?: boolean;
};
