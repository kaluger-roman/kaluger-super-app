import type { Lesson, Prisma, StudentTaxRuleMode } from "@prisma/client";
import { lockLessons, withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { getWebSocketManager } from "../../lib/wsManager";
import type { RefundCancellation, ShiftResult, UpdateLessonDto } from "../../types";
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
  nextLessonPaymentRevision,
  prepareExistingPaymentsForTopup,
  rememberPaymentOperation,
  singlePaymentResult,
  stageReceiptCreation,
} from "../paymentReceipts";
import { scheduleRemindersForLesson } from "../reminderScheduler";
import { broadcastStudentLessonUpdated } from "../studentLessonBroadcast";
import { transferCancelledPayment } from "./lessonCancellation";
import { UPDATED_LESSON_INCLUDE } from "./lessonUpdate.constants";
import {
  buildLessonUpdateData,
  isTimeChanging,
  paymentRemainderForLessonEdit,
  shouldPropagateRecurringPrice,
  shouldShiftRecurringSeries,
} from "./lessonUpdate.helpers";
import type {
  ApplyLessonUpdateParams,
  LessonUpdateResult,
  UpdatedLesson,
} from "./lessonUpdate.types";
import { validateUpdateData } from "./lessonUpdate.validators";

const isStandaloneTrial = (lesson: UpdatedLesson) =>
  lesson.studentId === null &&
  lesson.paymentAllocations.length > 0 &&
  lesson.paymentAllocations.every(
    (share) => share.receipt.isStandalone && share.receipt.studentId === null
  );

const canChangeStandaloneStudent = (lesson: UpdatedLesson) =>
  isStandaloneTrial(lesson) ||
  (lesson.paymentAllocations.length > 0 &&
    lesson.paymentAllocations.every(
      (share) => share.receipt.isStandalone && share.refundAllocations.length === 0
    ));

const linkedPaymentWouldChange = (lesson: UpdatedLesson, update: UpdateLessonDto) =>
  (update.isPaid !== undefined && update.isPaid !== lesson.isPaid) ||
  (update.paymentDate !== undefined &&
    (update.paymentDate === null ? null : new Date(update.paymentDate).getTime()) !==
      (lesson.paymentDate?.getTime() ?? null)) ||
  (update.receivedAmount !== undefined && !lesson.receivedAmount?.equals(update.receivedAmount)) ||
  (update.studentId !== undefined &&
    update.studentId !== lesson.studentId &&
    !canChangeStandaloneStudent(lesson));

const withoutPaymentFields = ({
  isPaid: _isPaid,
  paymentDate: _paymentDate,
  receivedAmount: _receivedAmount,
  expectedPaymentUpdatedAt: _expectedPaymentUpdatedAt,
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
  if (data.expectedPaymentUpdatedAt !== undefined) {
    const version =
      typeof data.expectedPaymentUpdatedAt === "string"
        ? Date.parse(data.expectedPaymentUpdatedAt)
        : NaN;
    if (!Number.isFinite(version))
      throw new LessonUpdateError(400, "Некорректная версия оплаты урока");
    if (version !== lesson.updatedAt.getTime()) {
      throw new PaymentReceiptError(409, "Оплата урока изменилась. Откройте её ещё раз.");
    }
  }
  if (lesson.paymentAllocations.length > 0 && linkedPaymentWouldChange(lesson, data)) {
    if (
      lesson.paymentAllocations.some((share) => share.refundAllocations.length > 0) &&
      data.isPaid === false
    ) {
      throw new PaymentReceiptError(
        409,
        "Нельзя снять отметку об оплате урока с возвратами. Проверьте возвраты в поступлении"
      );
    }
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
  studentTaxRule: StudentTaxRuleMode | null,
  refundCancellation?: RefundCancellation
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

  const transferred =
    updateData.status === "CANCELLED" &&
    (await transferCancelledPayment(tx, existingLesson, refundCancellation));
  if (existingLesson.paymentAllocations.length > 0) delete dataToUpdate.receivedAmount;
  dataToUpdate.paymentRemainderExpected = paymentRemainderForLessonEdit(updateData, existingLesson);
  dataToUpdate.updatedAt = nextLessonPaymentRevision(existingLesson.updatedAt);
  if (transferred) {
    dataToUpdate.isPaid = false;
    dataToUpdate.paymentDate = null;
    dataToUpdate.receivedAmount = null;
    dataToUpdate.paymentRemainderExpected = false;
  }

  const studentChanged =
    updateData.studentId !== undefined && updateData.studentId !== existingLesson.studentId;
  if (
    !transferred &&
    canChangeStandaloneStudent(existingLesson) &&
    (studentChanged ||
      (isStandaloneTrial(existingLesson) &&
        updateData.prospectName !== undefined &&
        updateData.prospectName.trim() !== existingLesson.prospectName))
  ) {
    await tx.paymentReceipt.updateMany({
      where: {
        id: { in: existingLesson.paymentAllocations.map((share) => share.receiptId) },
        tutorId: userId,
        studentId: existingLesson.studentId,
        isStandalone: true,
      },
      data: studentChanged
        ? { studentId: updateData.studentId, prospectName: null }
        : { prospectName: updateData.prospectName?.trim() },
    });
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

  const recurringPriceChanged = shouldPropagateRecurringPrice(updateData, existingLesson);
  if (recurringPriceChanged) {
    await updatePriceForFutureRecurringLessons(existingLesson, updateData.price ?? null, tx);
  }
  const result: ShiftResult | undefined = plannedShift
    ? await applyShiftFutureRecurringLessons(tx, plannedShift.planned)
    : undefined;

  const finalLesson =
    plannedShift || recurringPriceChanged
      ? await tx.lesson.findUniqueOrThrow({
          where: { id, tutorId: userId },
          include: UPDATED_LESSON_INCLUDE,
        })
      : lesson;
  return { lesson: finalLesson, result, plannedShift };
};

export const applyLessonUpdate = ({
  id,
  userId,
  updateData,
  paymentReceipt,
  refundCancellation,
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
    if (
      refundCancellation?.choice === "transfer" &&
      ((edit.price !== undefined && edit.price !== (existingLesson.price?.toNumber() ?? null)) ||
        (edit.studentId !== undefined && edit.studentId !== existingLesson.studentId) ||
        shouldShiftRecurringSeries(edit, existingLesson))
    ) {
      throw new PaymentReceiptError(
        409,
        "Сначала сохраните изменения урока, затем подтвердите перенос оплаты"
      );
    }
    let lessonBeforeEdit = existingLesson;
    if (paymentReceipt) {
      await stageReceiptCreation(tx, userId, paymentReceipt, id);
      await prepareExistingPaymentsForTopup(
        tx,
        userId,
        paymentReceipt.allocations.map(({ lessonId }) => lessonId)
      );
      lessonBeforeEdit = await tx.lesson.findUniqueOrThrow({
        where: { id, tutorId: userId },
        include: UPDATED_LESSON_INCLUDE,
      });
    }

    const change = await changeLesson(
      tx,
      userId,
      lessonBeforeEdit,
      lessonBeforeEdit.paymentAllocations.length > 0 ? withoutPaymentFields(edit) : edit,
      studentTaxRule,
      refundCancellation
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
    const recorded = await insertNewReceipt(
      tx,
      userId,
      timezone,
      paymentReceipt,
      snapshot,
      edit.paymentRemainderExpected === undefined
        ? undefined
        : { lessonId: id, expected: edit.paymentRemainderExpected }
    );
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
