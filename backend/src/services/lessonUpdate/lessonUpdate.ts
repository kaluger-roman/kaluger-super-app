import type { Lesson, Prisma, StudentTaxRuleMode } from "@prisma/client";
import { lockLessons, withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { getWebSocketManager } from "../../lib/wsManager";
import type { ShiftResult, UpdateLessonDto } from "../../types";
import {
  LessonUpdateError,
  PaymentReceiptError,
  RecurringShiftConflictError,
  SchedulingConflictError,
  isLessonTaxMode,
} from "../../utils";
import { automaticLessonTax, manualLessonTax } from "../lessonTax";
import {
  applyShiftFutureRecurringLessons,
  previewShiftFutureRecurringLessons,
  updatePriceForFutureRecurringLessons,
} from "../recurringHelpers";
import type { ShiftPreview } from "../recurringHelpers";
import {
  LINKED_PAYMENT_CONFLICT,
  findRecordedPaymentOperation,
  insertNewReceipt,
  loadNewAllocations,
  makePaymentOperationIdentity,
  movePaymentAllocation,
  rememberPaymentOperation,
  singlePaymentResult,
  stageReceiptCreation,
} from "../paymentReceipts";
import { scheduleRemindersForLesson } from "../reminderScheduler";
import { broadcastStudentLessonUpdated } from "../studentLessonBroadcast";
import { findNextUnpaidLesson } from "./lessonCancellation";
import { UPDATED_LESSON_INCLUDE } from "./lessonUpdate.constants";
import {
  buildLessonUpdateData,
  isTimeChanging,
  shouldPropagateRecurringPrice,
  shouldShiftRecurringSeries,
} from "./lessonUpdate.helpers";
import type {
  ApplyLessonUpdateParams,
  LessonUpdateResult,
  UpdatedLesson,
} from "./lessonUpdate.types";
import { validateUpdateData } from "./lessonUpdate.validators";

const linkedPaymentWouldChange = (lesson: UpdatedLesson, update: UpdateLessonDto) =>
  (update.isPaid !== undefined && update.isPaid !== lesson.isPaid) ||
  (update.paymentDate !== undefined &&
    (update.paymentDate === null ? null : new Date(update.paymentDate).getTime()) !==
      (lesson.paymentDate?.getTime() ?? null)) ||
  (update.receivedAmount !== undefined && !lesson.receivedAmount?.equals(update.receivedAmount)) ||
  (update.studentId !== undefined && update.studentId !== lesson.studentId);

const withoutPaymentFields = ({
  isPaid: _isPaid,
  paymentDate: _paymentDate,
  receivedAmount: _receivedAmount,
  ...data
}: UpdateLessonDto) => data;

const assertCanUpdateLesson = async (
  tx: Prisma.TransactionClient,
  userId: string,
  lesson: UpdatedLesson,
  data: UpdateLessonDto
) => {
  const validation = validateUpdateData(data, lesson);
  if (!validation.isValid) {
    throw new LessonUpdateError(400, validation.error || "Некорректные данные урока");
  }
  if (lesson.paymentAllocation && linkedPaymentWouldChange(lesson, data)) {
    throw new PaymentReceiptError(409, LINKED_PAYMENT_CONFLICT);
  }

  if (data.studentId && data.studentId !== lesson.studentId) {
    const student = await tx.student.findFirst({
      where: { id: data.studentId, tutorId: userId },
      select: { taxRule: true },
    });
    if (!student) throw new LessonUpdateError(404, "Ученик не найден");
    return student.taxRule;
  }
  return lesson.student?.taxRule ?? null;
};

const confirmNoSchedulingConflict = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonId: string,
  start: Date,
  end: Date
) => {
  const conflictingLesson = await tx.lesson.findFirst({
    where: {
      id: { not: lessonId },
      tutorId,
      status: { not: "CANCELLED" },
      startTime: { lt: end },
      endTime: { gt: start },
    },
  });
  if (conflictingLesson) {
    throw new SchedulingConflictError("Временной слот конфликтует с существующим уроком");
  }
};

const changeLesson = async (
  tx: Prisma.TransactionClient,
  userId: string,
  existingLesson: UpdatedLesson,
  updateData: UpdateLessonDto,
  studentTaxRule: StudentTaxRuleMode | null
) => {
  const { id } = existingLesson;
  const isLinkingStudent = !!updateData.studentId && !existingLesson.studentId;
  const { dataToUpdate, start, end } = buildLessonUpdateData(
    updateData,
    existingLesson,
    isLinkingStudent
  );

  if (updateData.taxChoice === "inherited") {
    const snapshot =
      dataToUpdate.legacySeriesTaxExempt === null ? null : existingLesson.legacySeriesTaxExempt;
    Object.assign(dataToUpdate, automaticLessonTax(studentTaxRule, snapshot));
  } else if (isLessonTaxMode(updateData.taxChoice)) {
    Object.assign(dataToUpdate, manualLessonTax(updateData.taxChoice === "withoutTax"));
  } else if (
    updateData.isTaxExempt !== undefined &&
    updateData.isTaxExempt !== existingLesson.isTaxExempt
  ) {
    Object.assign(dataToUpdate, manualLessonTax(updateData.isTaxExempt));
  }

  if (isTimeChanging(updateData)) await confirmNoSchedulingConflict(tx, userId, id, start, end);

  let plannedShift: ShiftPreview | undefined;
  if (shouldShiftRecurringSeries(updateData, existingLesson)) {
    plannedShift = await previewShiftFutureRecurringLessons(existingLesson, start, end, tx);
    if (plannedShift.conflicts.length > 0) {
      throw new RecurringShiftConflictError("Перенесенная серия конфликтует с другими уроками");
    }
  }

  if (
    updateData.status === "CANCELLED" &&
    existingLesson.isPaid &&
    existingLesson.paymentDate &&
    existingLesson.studentId
  ) {
    const next = await findNextUnpaidLesson(userId, existingLesson, tx);
    if (next) {
      const transfer = await tx.lesson.updateMany({
        where: {
          id: next.id,
          tutorId: userId,
          isPaid: false,
          status: { in: ["SCHEDULED", "RESCHEDULED"] },
        },
        data: {
          isPaid: true,
          paymentDate: existingLesson.paymentDate,
          receivedAmount: existingLesson.receivedAmount ?? existingLesson.price ?? 0,
        },
      });
      if (transfer.count > 0) {
        if (existingLesson.paymentAllocation) await movePaymentAllocation(tx, id, next);
        dataToUpdate.isPaid = false;
        dataToUpdate.paymentDate = null;
        dataToUpdate.receivedAmount = null;
      }
    }
  }

  const lesson = await tx.lesson.update({
    where: { id, tutorId: userId },
    data: dataToUpdate,
    include: UPDATED_LESSON_INCLUDE,
  });

  // Calls of another student stay in that student's history, but no longer belong to the lesson.
  await tx.callRecord.updateMany({
    where: { lessonId: id, ...(lesson.studentId && { studentId: { not: lesson.studentId } }) },
    data: { lessonId: null },
  });

  if (shouldPropagateRecurringPrice(updateData, existingLesson)) {
    await updatePriceForFutureRecurringLessons(existingLesson, updateData.price ?? null, tx);
  }
  const result: ShiftResult | undefined = plannedShift
    ? await applyShiftFutureRecurringLessons(tx, plannedShift.planned)
    : undefined;

  return { lesson, result, plannedShift };
};

export const applyLessonUpdate = ({
  id,
  userId,
  updateData,
  paymentReceipt,
  timezone = "UTC",
}: ApplyLessonUpdateParams): Promise<LessonUpdateResult> =>
  withLessonWriteTransaction(userId, async (tx) => {
    await lockLessons(tx, userId, [id]);
    const existingLesson = await tx.lesson.findFirst({
      where: { id, tutorId: userId },
      include: UPDATED_LESSON_INCLUDE,
    });
    if (!existingLesson) throw new LessonUpdateError(404, "Урок не найден");

    const edit = paymentReceipt ? withoutPaymentFields(updateData) : updateData;
    const identity = paymentReceipt
      ? makePaymentOperationIdentity(
          userId,
          paymentReceipt.requestId,
          "lesson-edit",
          id,
          edit,
          paymentReceipt,
          timezone
        )
      : null;
    if (identity) {
      const replay = await findRecordedPaymentOperation(tx, identity);
      if (replay) {
        return {
          existingLesson,
          lesson: existingLesson,
          paymentReceipt: singlePaymentResult(replay),
          replayed: true,
        };
      }
    }

    const studentTaxRule = await assertCanUpdateLesson(tx, userId, existingLesson, edit);
    if (paymentReceipt) await stageReceiptCreation(tx, userId, paymentReceipt, id);

    const change = await changeLesson(
      tx,
      userId,
      existingLesson,
      existingLesson.paymentAllocation ? withoutPaymentFields(edit) : edit,
      studentTaxRule
    );
    if (!paymentReceipt || !identity) return { existingLesson, ...change };

    // The form can change the price or move other selected lessons in the series.
    // Versions were checked before the form's own writes in this transaction.
    const snapshot = await loadNewAllocations(
      tx,
      userId,
      paymentReceipt.studentId,
      paymentReceipt.allocations,
      { skipVersionCheck: true }
    );
    const recorded = await insertNewReceipt(tx, userId, timezone, paymentReceipt, snapshot);
    await rememberPaymentOperation(tx, identity, recorded);
    const lesson = await tx.lesson.findUniqueOrThrow({
      where: { id, tutorId: userId },
      include: UPDATED_LESSON_INCLUDE,
    });
    return { existingLesson, ...change, lesson, paymentReceipt: singlePaymentResult(recorded) };
  });

export const syncAfterLessonUpdate = async (
  id: string,
  existingLesson: Lesson,
  updateData: UpdateLessonDto,
  { lesson, result }: LessonUpdateResult
) => {
  if (result?.shifted && result.shifted > 0) {
    console.log(`Shifted ${result.shifted} future recurring lessons`);
    for (const shiftedId of result.shiftedIds ?? []) {
      await scheduleRemindersForLesson(shiftedId, { replaceExisting: true });
    }
  }

  if (result?.shiftedIds?.includes(id)) return;
  const replaceExisting = isTimeChanging(updateData) || lesson.status !== existingLesson.status;
  if (replaceExisting || lesson.status === "SCHEDULED" || lesson.status === "RESCHEDULED") {
    await scheduleRemindersForLesson(id, { replaceExisting });
  }
};

export const notifyLessonUpdated = (
  userId: string,
  existingLesson: Lesson,
  updateData: UpdateLessonDto,
  lesson: UpdatedLesson,
  plannedShift: ShiftPreview | undefined
) => {
  if (updateData.status && updateData.status !== existingLesson.status) {
    getWebSocketManager()?.broadcastLessonStatusUpdate(lesson.id, lesson.status, userId);
  }

  void broadcastStudentLessonUpdated({
    id: lesson.id,
    subject: lesson.subject,
    startTime: lesson.startTime,
    endTime: lesson.endTime,
    status: lesson.status,
  });

  // Также сообщаем ученику о каждом сдвинутом уроке серии — иначе у него
  // в расписании останутся старые времена для всех уроков, кроме базового.
  for (const planned of plannedShift?.planned ?? []) {
    if (planned.original.id === lesson.id) continue;
    void broadcastStudentLessonUpdated({
      id: planned.original.id,
      subject: planned.original.subject,
      startTime: planned.shiftedStart,
      endTime: planned.shiftedEnd,
      status: planned.original.status,
    });
  }
};
