import { LessonStatus } from "@prisma/client";
import type { Lesson } from "@prisma/client";
import type { UpdateLessonDto } from "../../types";
import {
  CONTACT_METHODS,
  truncateToMinute,
  MAX_RECEIVED_AMOUNT,
  RECEIVED_AMOUNT_INVALID_ERROR,
  RECEIVED_AMOUNT_UNPAID_ERROR,
  getLessonTaxInputError,
  TAX_INHERITANCE_REQUIRES_STUDENT,
} from "../../utils";

const isValidReceivedAmount = (value: unknown): boolean =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= MAX_RECEIVED_AMOUNT &&
  Math.abs(Math.round(value * 100) - value * 100) <= 1e-6;

export const validateUpdateData = (updateData: UpdateLessonDto, existingLesson: Lesson) => {
  if (updateData.startTime || updateData.endTime) {
    if (existingLesson.status === "CANCELLED") {
      return {
        isValid: false,
        error: "Невозможно перенести отменённый урок. Сначала восстановите урок",
        statusCode: 400,
      };
    }
    const start = updateData.startTime
      ? truncateToMinute(new Date(updateData.startTime))
      : existingLesson.startTime;
    const end = updateData.endTime
      ? truncateToMinute(new Date(updateData.endTime))
      : existingLesson.endTime;

    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) {
      return {
        isValid: false,
        error: "Время окончания должно быть позже времени начала",
      };
    }
  }

  if (
    updateData.price !== undefined &&
    updateData.price !== null &&
    (typeof updateData.price !== "number" ||
      !Number.isFinite(updateData.price) ||
      updateData.price < 0)
  ) {
    return { isValid: false, error: "Цена должна быть положительной" };
  }

  if (updateData.grade && (updateData.grade < 1 || updateData.grade > 5)) {
    return { isValid: false, error: "Оценка должна быть от 1 до 5" };
  }

  const taxError = getLessonTaxInputError(updateData.isTaxExempt, updateData.taxChoice);
  if (taxError) return { isValid: false, error: taxError };
  if (updateData.taxChoice === "inherited" && !(updateData.studentId ?? existingLesson.studentId)) {
    return { isValid: false, error: TAX_INHERITANCE_REQUIRES_STUDENT };
  }

  if (updateData.isPaid !== undefined && typeof updateData.isPaid !== "boolean") {
    return { isValid: false, error: "Некорректная отметка об оплате" };
  }

  if (
    updateData.paymentRemainderExpected !== undefined &&
    typeof updateData.paymentRemainderExpected !== "boolean"
  ) {
    return { isValid: false, error: "Некорректная отметка об ожидаемой доплате" };
  }

  if (
    updateData.paymentDate !== undefined &&
    updateData.paymentDate !== null &&
    ((typeof updateData.paymentDate !== "string" && !(updateData.paymentDate instanceof Date)) ||
      !Number.isFinite(new Date(updateData.paymentDate).getTime()))
  ) {
    return { isValid: false, error: "Некорректная дата оплаты" };
  }

  if (updateData.receivedAmount !== undefined) {
    if (!isValidReceivedAmount(updateData.receivedAmount)) {
      return { isValid: false, error: RECEIVED_AMOUNT_INVALID_ERROR };
    }
    if ((updateData.isPaid ?? existingLesson.isPaid) !== true) {
      return { isValid: false, error: RECEIVED_AMOUNT_UNPAID_ERROR };
    }
  }

  if (updateData.status !== undefined && !Object.values(LessonStatus).includes(updateData.status)) {
    return { isValid: false, error: "Некорректный статус урока" };
  }

  if (
    "studentId" in updateData &&
    (typeof updateData.studentId !== "string" || !updateData.studentId)
  ) {
    return { isValid: false, error: "Нельзя отвязать ученика от урока" };
  }

  const hasProspectFields =
    "prospectName" in updateData ||
    "prospectPhone" in updateData ||
    "prospectContactMethod" in updateData;

  if (hasProspectFields && (existingLesson.studentId || updateData.studentId)) {
    return {
      isValid: false,
      error: "Данные пробного ученика нельзя указывать вместе с учеником",
    };
  }

  if ("prospectName" in updateData && !updateData.prospectName?.trim()) {
    return {
      isValid: false,
      error: "Имя ученика для пробного урока обязательно",
    };
  }

  if (
    updateData.prospectContactMethod !== undefined &&
    !CONTACT_METHODS.includes(updateData.prospectContactMethod)
  ) {
    return {
      isValid: false,
      error: "Недопустимый способ связи (WhatsApp, Telegram или MAX)",
    };
  }

  if (updateData.isRecurring && !existingLesson.studentId && !updateData.studentId) {
    return {
      isValid: false,
      error: "Пробный урок без ученика не может быть повторяющимся",
    };
  }

  return { isValid: true };
};
