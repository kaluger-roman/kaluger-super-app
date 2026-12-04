import type { Lesson, Prisma, Student } from "@prisma/client";
import { withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { getWebSocketManager } from "../../lib/wsManager";
import type { CreateLessonDto } from "../../types";
import { isLessonTaxMode, SchedulingConflictError } from "../../utils";
import { truncateToMinute } from "../../utils/time";
import { automaticLessonTax, manualLessonTax } from "../lessonTax";
import { scheduleRemindersForLesson } from "../reminderScheduler";
import { LESSON_STUDENT_INCLUDE } from "../lessonsQuery";
import { broadcastStudentLessonCreated } from "../studentLessonBroadcast";
import {
  buildRecurringSlots,
  checkSchedulingConflicts,
  computeLessonStatus,
} from "./lessonCreation.helpers";
import type { CreatedLessons, LessonWithStudent } from "./lessonCreation.types";

const createSingleLesson = async (
  tx: Prisma.TransactionClient,
  userId: string,
  data: CreateLessonDto,
  student: Student | null
): Promise<LessonWithStudent> => {
  const start = truncateToMinute(new Date(data.startTime));
  const end = truncateToMinute(new Date(data.endTime));
  const computedStatus = computeLessonStatus(start, end, truncateToMinute(new Date()));
  const lessonPrice = student ? (data.price ?? student.hourlyRate) : (data.price ?? 0);
  const manualValue = isLessonTaxMode(data.taxChoice)
    ? data.taxChoice === "withoutTax"
    : data.isTaxExempt;
  const tax =
    manualValue === undefined
      ? automaticLessonTax(student?.taxRule ?? null)
      : manualLessonTax(manualValue);

  const conflicts = await checkSchedulingConflicts(userId, start, end, tx);
  if (conflicts.length > 0) {
    throw new SchedulingConflictError("Временной слот конфликтует с существующим уроком");
  }
  return tx.lesson.create({
    data: {
      subject: data.subject,
      lessonType: data.lessonType,
      description: data.description,
      startTime: start,
      endTime: end,
      price: lessonPrice,
      homework: data.homework,
      notes: data.notes,
      ...(computedStatus ? { status: computedStatus } : {}),
      isRecurring: false,
      ...tax,
      tutorId: userId,
      studentId: data.studentId ?? null,
      prospectName: data.prospectName?.trim() ?? null,
      prospectPhone: data.prospectPhone ?? null,
      prospectContactMethod: data.prospectContactMethod ?? null,
    },
    include: LESSON_STUDENT_INCLUDE,
  });
};

const createRecurringLessons = async (
  tx: Prisma.TransactionClient,
  userId: string,
  data: CreateLessonDto,
  student: Student
): Promise<CreatedLessons> => {
  const start = truncateToMinute(new Date(data.startTime));
  const end = truncateToMinute(new Date(data.endTime));
  const lessonPrice = data.price ?? student.hourlyRate;
  const candidateSlots = buildRecurringSlots(start, end);

  const defaultTax =
    data.isTaxExempt === undefined
      ? automaticLessonTax(student.taxRule)
      : manualLessonTax(data.isTaxExempt);
  const firstSlotTax = isLessonTaxMode(data.taxChoice)
    ? manualLessonTax(data.taxChoice === "withoutTax")
    : null;

  const slotsToCreate: Prisma.LessonCreateManyInput[] = [];
  let firstTaxExceptionSkipped = false;
  for (const slot of candidateSlots) {
    const conflicts = await checkSchedulingConflicts(userId, slot.start, slot.end, tx);
    if (conflicts.length > 0) {
      if (slot.isFirst && firstSlotTax) firstTaxExceptionSkipped = true;
      continue;
    }
    slotsToCreate.push({
      subject: data.subject,
      lessonType: data.lessonType,
      description: slot.isFirst ? data.description : undefined,
      startTime: slot.start,
      endTime: slot.end,
      price: lessonPrice,
      homework: slot.isFirst ? data.homework : undefined,
      notes: slot.isFirst ? data.notes : undefined,
      isRecurring: true,
      ...(slot.isFirst && firstSlotTax ? firstSlotTax : defaultTax),
      tutorId: userId,
      studentId: student.id,
    });
  }

  if (slotsToCreate.length === 0) {
    throw new SchedulingConflictError(
      "Невозможно создать регулярные уроки из-за конфликтов в расписании"
    );
  }

  const created = await tx.lesson.createManyAndReturn({ data: slotsToCreate });
  const first = await tx.lesson.findFirstOrThrow({
    where: { id: { in: created.map(({ id }) => id) } },
    orderBy: { startTime: "asc" },
    include: LESSON_STUDENT_INCLUDE,
  });
  return { created, first, firstTaxExceptionSkipped };
};

export const createScheduledLessons = (userId: string, data: CreateLessonDto) =>
  withLessonWriteTransaction(userId, async (tx): Promise<CreatedLessons | null> => {
    const student = data.studentId
      ? await tx.student.findFirst({ where: { id: data.studentId, tutorId: userId } })
      : null;
    if (data.studentId && !student) return null;
    if (data.isRecurring && student) return createRecurringLessons(tx, userId, data, student);

    const first = await createSingleLesson(tx, userId, data, student);
    return { created: [first], first, firstTaxExceptionSkipped: false };
  });

export const notifyLessonsCreated = (userId: string, lessons: Lesson[], primary: Lesson | null) => {
  for (const lesson of lessons) {
    if (lesson.status === "SCHEDULED") {
      scheduleRemindersForLesson(lesson.id).catch((err) =>
        console.error("Failed to schedule reminders:", err)
      );
    }
  }

  const wsManager = getWebSocketManager();
  if (wsManager && primary) {
    wsManager.broadcastLessonStatusUpdate(primary.id, primary.status, userId);
  }

  for (const lesson of lessons) {
    void broadcastStudentLessonCreated(lesson);
  }
};
