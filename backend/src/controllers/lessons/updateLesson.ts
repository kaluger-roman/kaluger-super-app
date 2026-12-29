import type { Response } from "express";
import type { UpdateLessonDto } from "../../types";
import type { AuthRequest } from "../../middleware/auth";
import {
  applyLessonUpdate,
  notifyLessonUpdated,
  syncAfterLessonUpdate,
} from "../../services/lessonUpdate";
import { tryAttachCommissionToLessons } from "../../services/commission";
import { toLessonPaymentView } from "../../services/lessonsQuery";
import { paymentTimezone } from "../../services/paymentReceipts";
import {
  LessonUpdateError,
  PaymentReceiptError,
  RecurringShiftConflictError,
  SchedulingConflictError,
} from "../../utils";
import { parseCreatePaymentReceipt } from "../paymentReceipts";

import { readRefundCancellation } from "./updateLesson.validators";

const LESSON_EDIT_FIELDS = [
  "subject",
  "lessonType",
  "description",
  "startTime",
  "endTime",
  "price",
  "studentId",
  "prospectName",
  "prospectPhone",
  "prospectContactMethod",
  "homework",
  "notes",
  "isRecurring",
  "isPaid",
  "paymentDate",
  "receivedAmount",
  "expectedPaymentUpdatedAt",
  "paymentRemainderExpected",
  "isTaxExempt",
  "taxChoice",
  "isHomeworkSentByTeacher",
  "grade",
  "status",
] as const satisfies readonly (keyof UpdateLessonDto)[];

const readLessonEdit = (body: unknown) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new LessonUpdateError(400, "Некорректные данные урока");
  }
  const fields: Record<string, unknown> = body as Record<string, unknown>;
  const updateData: UpdateLessonDto = Object.fromEntries(
    LESSON_EDIT_FIELDS.filter((key) => Object.hasOwn(fields, key)).map((key) => [key, fields[key]])
  );
  return {
    updateData,
    refundCancellation: readRefundCancellation(fields),
    paymentReceipt:
      fields.paymentReceipt === undefined
        ? undefined
        : parseCreatePaymentReceipt(fields.paymentReceipt),
  };
};

export const updateLesson = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user!.userId;
    const { updateData, paymentReceipt, refundCancellation } = readLessonEdit(req.body);
    const updated = await applyLessonUpdate({
      id,
      userId,
      updateData,
      paymentReceipt,
      refundCancellation,
      timezone: paymentTimezone(req.headers["x-timezone"]),
    });
    if (!updated.replayed) {
      try {
        await syncAfterLessonUpdate(id, updated.existingLesson, updateData, updated);
      } catch (error) {
        console.error("Sync after lesson update error:", error);
      }
    }

    const [lesson] = await tryAttachCommissionToLessons(userId, [
      toLessonPaymentView(updated.lesson),
    ]);
    res.json({
      message: "Урок успешно обновлен",
      lesson,
      ...(updated.paymentReceipt && { paymentReceipt: updated.paymentReceipt }),
    });

    if (!updated.replayed) {
      notifyLessonUpdated(
        userId,
        updated.existingLesson,
        updateData,
        updated.lesson,
        updated.plannedShift
      );
    }
    return;
  } catch (error) {
    if (error instanceof PaymentReceiptError && error.statusCode === 409) {
      return res.status(409).json({ error: error.message, code: "PAYMENT_RECEIPT_CONFLICT" });
    }
    if (error instanceof LessonUpdateError || error instanceof PaymentReceiptError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    if (error instanceof SchedulingConflictError || error instanceof RecurringShiftConflictError) {
      return res.status(409).json({ error: error.message });
    }
    console.error("Update lesson error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
