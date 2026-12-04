import type { Lesson } from "@prisma/client";
import type { UpdateLessonDto } from "../../types";
import { truncateToMinute } from "../../utils/time";
import {
  clearRecurringOrigin,
  getRecurringLessonTemplate,
  getRecurringTemplateStart,
} from "../recurringHelpers";
import type { PreparedLessonUpdate } from "./lessonUpdate.types";

export const resolveUpdatedTimes = (updateData: UpdateLessonDto, existingLesson: Lesson) => ({
  start: updateData.startTime
    ? truncateToMinute(new Date(updateData.startTime))
    : truncateToMinute(new Date(existingLesson.startTime)),
  end: updateData.endTime
    ? truncateToMinute(new Date(updateData.endTime))
    : truncateToMinute(new Date(existingLesson.endTime)),
});

export const computeUpdatedStatus = (
  updateData: UpdateLessonDto,
  existingLesson: Lesson,
  start: Date,
  end: Date,
  now: Date
): UpdateLessonDto["status"] | undefined => {
  if (updateData.status === "CANCELLED") {
    return undefined;
  }
  if (!updateData.status && existingLesson.status === "CANCELLED") {
    return "CANCELLED";
  }
  if (end.getTime() <= now.getTime()) {
    return "COMPLETED";
  }
  if (start.getTime() <= now.getTime() && end.getTime() > now.getTime()) {
    return "IN_PROGRESS";
  }
  return undefined;
};

export const isTimeChanging = (updateData: UpdateLessonDto) =>
  !!(updateData.startTime || updateData.endTime);

export const shouldShiftRecurringSeries = (updateData: UpdateLessonDto, existingLesson: Lesson) =>
  existingLesson.isRecurring &&
  existingLesson.recurringOriginalStartTime === null &&
  !existingLesson.recurringOriginalUnknown &&
  isTimeChanging(updateData) &&
  existingLesson.status === "SCHEDULED" &&
  updateData.status !== "RESCHEDULED";

export const shouldPropagateRecurringPrice = (
  updateData: UpdateLessonDto,
  existingLesson: Lesson
) =>
  existingLesson.isRecurring &&
  existingLesson.recurringOriginalStartTime === null &&
  !existingLesson.recurringOriginalUnknown &&
  Object.prototype.hasOwnProperty.call(updateData, "price") &&
  existingLesson.status === "SCHEDULED" &&
  updateData.status !== "RESCHEDULED";

export const resolveReceivedAmount = (
  updateData: UpdateLessonDto,
  existingLesson: Lesson
): number | null | undefined => {
  const wasPaid = existingLesson.isPaid;
  const willPay = updateData.isPaid ?? wasPaid;

  if (wasPaid && !willPay) {
    return null;
  }
  if (!wasPaid && willPay) {
    return updateData.receivedAmount ?? updateData.price ?? existingLesson.price?.toNumber() ?? 0;
  }
  if (wasPaid && willPay && updateData.receivedAmount !== undefined) {
    return updateData.receivedAmount;
  }
  return undefined;
};

const leavesRecurringPattern = (updateData: UpdateLessonDto, existingLesson: Lesson) =>
  updateData.isRecurring === false ||
  (updateData.studentId !== undefined && updateData.studentId !== existingLesson.studentId);

const recurringOriginAfterUpdate = (
  updateData: UpdateLessonDto,
  lesson: Lesson,
  start: Date,
  end: Date
) => {
  if (leavesRecurringPattern(updateData, lesson)) return null;
  const rescheduling = updateData.status === "RESCHEDULED";
  const restoring = Boolean(lesson.recurringOriginalStartTime) && updateData.status === "SCHEDULED";
  if (
    !lesson.isRecurring ||
    lesson.recurringOriginalUnknown ||
    (!rescheduling && !restoring && !isTimeChanging(updateData)) ||
    shouldShiftRecurringSeries(updateData, lesson)
  ) {
    return undefined;
  }
  const original = getRecurringTemplateStart(lesson);
  const template = getRecurringLessonTemplate(lesson);
  const price =
    updateData.price === undefined
      ? (lesson.price?.toString() ?? null)
      : (updateData.price?.toString() ?? null);
  const matchesTemplate =
    start.getTime() === original.getTime() &&
    end.getTime() - start.getTime() === template.durationMs &&
    price === template.price &&
    (updateData.subject ?? lesson.subject) === template.subject &&
    (updateData.lessonType ?? lesson.lessonType) === template.lessonType;
  return !rescheduling && matchesTemplate ? null : original;
};

export const buildLessonUpdateData = (
  updateData: UpdateLessonDto,
  existingLesson: Lesson,
  isLinkingStudent: boolean,
  now: Date = truncateToMinute(new Date())
): PreparedLessonUpdate => {
  const { start, end } = resolveUpdatedTimes(updateData, existingLesson);
  const {
    receivedAmount: _rawReceivedAmount,
    isTaxExempt: _legacyTax,
    taxChoice: _tax,
    ...fields
  } = updateData;
  const recurringOriginalStartTime = recurringOriginAfterUpdate(
    updateData,
    existingLesson,
    start,
    end
  );
  const recurringOrigin =
    recurringOriginalStartTime === null
      ? clearRecurringOrigin
      : recurringOriginalStartTime
        ? {
            recurringOriginalStartTime,
            recurringOriginalDetails: getRecurringLessonTemplate(existingLesson),
          }
        : {};
  const computedStatus = computeUpdatedStatus(updateData, existingLesson, start, end, now);
  const receivedAmount = resolveReceivedAmount(updateData, existingLesson);

  return {
    start,
    end,
    dataToUpdate: {
      ...fields,
      ...(receivedAmount !== undefined ? { receivedAmount } : {}),
      ...(updateData.startTime ? { startTime: start } : {}),
      ...(updateData.endTime ? { endTime: end } : {}),
      ...(computedStatus && (computedStatus !== existingLesson.status || updateData.status)
        ? { status: computedStatus }
        : {}),
      ...recurringOrigin,
      ...(updateData.isRecurring === false && { recurringOriginalUnknown: false }),
      ...(leavesRecurringPattern(updateData, existingLesson)
        ? { legacySeriesTaxExempt: null }
        : {}),
      ...(updateData.prospectName !== undefined
        ? { prospectName: updateData.prospectName.trim() }
        : {}),
      ...(isLinkingStudent
        ? { prospectName: null, prospectPhone: null, prospectContactMethod: null }
        : {}),
    },
  };
};
