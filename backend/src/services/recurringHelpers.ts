import { LessonType, Prisma, Subject } from "@prisma/client";
import type { Lesson, PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";
import type { ShiftResult } from "../types";
import { truncateToMinute } from "../utils/time";
import {
  fromKopecks,
  lessonPaymentAmounts,
  nextLessonPaymentRevision,
  paymentRemainderAfterChange,
  PAYMENT_ALLOCATIONS_INCLUDE,
} from "./paymentReceipts";

type PrismaLike = PrismaClient | Prisma.TransactionClient;

type PlannedShift = {
  original: Lesson;
  shiftedStart: Date;
  shiftedEnd: Date;
};

type ShiftConflict = {
  lessonId: string;
  conflictingLessonId: string;
};

export type ShiftPreview = {
  planned: PlannedShift[];
  conflicts: ShiftConflict[];
};

export const getRecurringTemplateStart = (
  lesson: Pick<Lesson, "startTime" | "recurringOriginalStartTime">
) => new Date(lesson.recurringOriginalStartTime ?? lesson.startTime);

type RecurringLessonTemplate = Pick<Lesson, "subject" | "lessonType"> & {
  durationMs: number;
  price: string | null;
};

export const clearRecurringOrigin = {
  recurringOriginalStartTime: null,
  recurringOriginalDetails: Prisma.DbNull,
};

export const getRecurringLessonTemplate = (lesson: Lesson): RecurringLessonTemplate => {
  const saved = lesson.recurringOriginalDetails;
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    const subject = Object.values(Subject).find((value) => value === saved.subject);
    const lessonType = Object.values(LessonType).find((value) => value === saved.lessonType);
    const { durationMs, price } = saved;
    if (
      subject &&
      lessonType &&
      typeof durationMs === "number" &&
      durationMs > 0 &&
      (typeof price === "string" || price === null)
    )
      return { subject, lessonType, durationMs, price };
  }
  return {
    subject: lesson.subject,
    lessonType: lesson.lessonType,
    durationMs: lesson.endTime.getTime() - lesson.startTime.getTime(),
    price: lesson.price?.toString() ?? null,
  };
};

// Build a stable grouping key for recurring lessons
export const getRecurringLessonKey = (lesson: Lesson, start = new Date(lesson.startTime)) => {
  const t = truncateToMinute(start);
  const weekday = t.getUTCDay();
  const hour = t.getUTCHours();
  const minute = t.getUTCMinutes();

  return `${lesson.tutorId}-${lesson.studentId}-${weekday}-${hour}-${minute}`;
};

// Group recurring lessons by a pattern: tutorId-studentId-weekday-hour-minute
// Returns a Map where the value is the latest lesson for that pattern
export const groupRecurringLessonsByPattern = <T extends Lesson>(lessons: T[]) => {
  const lessonGroups = new Map<string, T>();

  for (const lesson of lessons) {
    const key = getRecurringLessonKey(lesson, getRecurringTemplateStart(lesson));
    const previous = lessonGroups.get(key);
    const start = getRecurringTemplateStart(lesson).getTime();
    const previousStart = previous ? getRecurringTemplateStart(previous).getTime() : -Infinity;

    // Keep the latest lesson for the group
    if (
      !previous ||
      start > previousStart ||
      (start === previousStart && lesson.id > previous.id)
    ) {
      lessonGroups.set(key, lesson);
    }
  }

  return lessonGroups;
};

// Compute (without persisting) the set of recurring lessons that would shift
// when a base lesson's time changes, plus any conflicts those shifts would
// cause. Returns the plan so callers can apply it inside an outer transaction
// — this prevents the partial-state bug where the base lesson commits but the
// shifts are aborted by a late-detected conflict.
export const previewShiftFutureRecurringLessons = async (
  existingLesson: Lesson,
  newStart: Date,
  newEnd: Date,
  client: PrismaLike = prisma
): Promise<ShiftPreview> => {
  const oldStart = truncateToMinute(new Date(existingLesson.startTime));
  const oldEnd = truncateToMinute(new Date(existingLesson.endTime));

  const deltaStart = newStart.getTime() - oldStart.getTime();
  const deltaEnd = newEnd.getTime() - oldEnd.getTime();

  const key = getRecurringLessonKey(existingLesson);

  const futureLessons = await client.lesson.findMany({
    where: {
      tutorId: existingLesson.tutorId,
      studentId: existingLesson.studentId,
      isRecurring: true,
      recurringOriginalStartTime: null,
      recurringOriginalUnknown: false,
      status: "SCHEDULED",
    },
  });

  const groups = groupRecurringLessonsByPattern(futureLessons.concat(existingLesson));
  const base = groups.get(key);

  if (!base) {
    return { planned: [], conflicts: [] };
  }

  const toShift = futureLessons.filter((l) => getRecurringLessonKey(l) === key);

  const planned: PlannedShift[] = toShift.map((l) => {
    const shiftedStart = truncateToMinute(new Date(new Date(l.startTime).getTime() + deltaStart));
    const shiftedEnd = truncateToMinute(new Date(new Date(l.endTime).getTime() + deltaEnd));
    return { original: l, shiftedStart, shiftedEnd };
  });

  const plannedIds = planned.map((pl) => pl.original.id);

  const conflictResults = await Promise.all(
    planned.map(async (p) => {
      const conflict = await client.lesson.findFirst({
        where: {
          id: { notIn: plannedIds },
          tutorId: existingLesson.tutorId,
          status: { not: "CANCELLED" },
          AND: [{ startTime: { lt: p.shiftedEnd } }, { endTime: { gt: p.shiftedStart } }],
        },
      });
      return { planned: p, conflict };
    })
  );

  const conflicts: ShiftConflict[] = conflictResults
    .filter((r) => !!r.conflict)
    .map((r) => ({
      lessonId: r.planned.original.id,
      conflictingLessonId: r.conflict!.id,
    }));

  return { planned, conflicts };
};

// Apply a pre-computed set of recurring shifts inside the given transaction.
export const applyShiftFutureRecurringLessons = async (
  tx: Prisma.TransactionClient,
  planned: PlannedShift[]
): Promise<ShiftResult> => {
  if (planned.length === 0) {
    return { shifted: 0 };
  }

  for (const p of planned) {
    await tx.lesson.update({
      where: { id: p.original.id },
      data: { startTime: p.shiftedStart, endTime: p.shiftedEnd },
    });
  }

  const { original, shiftedStart, shiftedEnd } = planned[0];
  const previousKey = getRecurringLessonKey(original);
  const delta = shiftedStart.getTime() - original.startTime.getTime();
  const durationDelta = shiftedEnd.getTime() - original.endTime.getTime() - delta;
  if (delta !== 0 || durationDelta !== 0) {
    const movedLessons = await tx.lesson.findMany({
      where: {
        tutorId: original.tutorId,
        studentId: original.studentId,
        isRecurring: true,
        recurringOriginalStartTime: { not: null },
      },
    });
    for (const lesson of movedLessons.filter(
      (item) => getRecurringLessonKey(item, getRecurringTemplateStart(item)) === previousKey
    )) {
      const newOrigin = new Date(getRecurringTemplateStart(lesson).getTime() + delta);
      const template = getRecurringLessonTemplate(lesson);
      await tx.lesson.update({
        where: { id: lesson.id },
        data: {
          recurringOriginalStartTime: newOrigin,
          recurringOriginalDetails: {
            ...template,
            durationMs: template.durationMs + durationDelta,
          },
        },
      });
    }
  }

  return {
    shifted: planned.length,
    shiftedIds: planned.map((p) => p.original.id),
  };
};

// Shift future recurring lessons in the same group when a base lesson time changes.
// If any planned shift conflicts with existing lessons, abort all shifts and return conflicts.
export const shiftFutureRecurringLessons = async (
  existingLesson: Lesson,
  newStart: Date,
  newEnd: Date
): Promise<ShiftResult> => {
  const preview = await previewShiftFutureRecurringLessons(existingLesson, newStart, newEnd);

  if (preview.conflicts.length > 0) {
    return { shifted: 0, conflicts: preview.conflicts };
  }

  return prisma.$transaction((tx) => applyShiftFutureRecurringLessons(tx, preview.planned));
};

// Update price for future recurring lessons in the same group
export const updatePriceForFutureRecurringLessons = async (
  existingLesson: Lesson,
  newPrice: number | null,
  client: PrismaLike = prisma
): Promise<{ updated: number }> => {
  const key = getRecurringLessonKey(existingLesson);

  const futureLessons = await client.lesson.findMany({
    where: {
      tutorId: existingLesson.tutorId,
      studentId: existingLesson.studentId,
      isRecurring: true,
      recurringOriginalUnknown: false,
      OR: [
        { status: "SCHEDULED" },
        { status: "RESCHEDULED", recurringOriginalStartTime: { not: null } },
      ],
    },
    include: PAYMENT_ALLOCATIONS_INCLUDE,
  });

  const series = futureLessons.filter(
    (lesson) => getRecurringLessonKey(lesson, getRecurringTemplateStart(lesson)) === key
  );
  const toUpdate = series.filter(
    ({ recurringOriginalStartTime }) => recurringOriginalStartTime === null
  );

  for (const lesson of series.filter(
    ({ recurringOriginalStartTime }) => recurringOriginalStartTime !== null
  )) {
    await client.lesson.update({
      where: { id: lesson.id },
      data: {
        updatedAt: nextLessonPaymentRevision(lesson.updatedAt),
        recurringOriginalDetails: {
          ...getRecurringLessonTemplate(lesson),
          price: newPrice === null ? null : String(newPrice),
        },
      },
    });
  }

  if (toUpdate.length === 0) return { updated: 0 };

  const price = newPrice === null ? null : new Prisma.Decimal(newPrice).toDecimalPlaces(2);
  const unchangedAmounts = new Map<boolean, Lesson[]>();
  for (const lesson of toUpdate) {
    const { netKopecks, grossKopecks } = lessonPaymentAmounts(lesson);
    const expected = paymentRemainderAfterChange(
      lesson.isPaid,
      price,
      netKopecks,
      lesson.paymentRemainderExpected || !lesson.price?.times(100).gt(netKopecks)
    );
    const legacyAmount =
      lesson.isPaid && lesson.receivedAmount === null && !lesson.paymentAllocations.length
        ? fromKopecks(grossKopecks)
        : undefined;
    if (
      (price === null ? lesson.price === null : lesson.price?.equals(price)) &&
      expected === lesson.paymentRemainderExpected &&
      legacyAmount === undefined
    ) {
      continue;
    }
    if (legacyAmount !== undefined) {
      await client.lesson.update({
        where: { id: lesson.id, tutorId: existingLesson.tutorId },
        data: {
          price: newPrice,
          paymentRemainderExpected: expected,
          receivedAmount: legacyAmount,
          updatedAt: nextLessonPaymentRevision(lesson.updatedAt),
        },
      });
    } else {
      const lessons = unchangedAmounts.get(expected) ?? [];
      lessons.push(lesson);
      unchangedAmounts.set(expected, lessons);
    }
  }

  for (const [expected, lessons] of unchangedAmounts) {
    const latestRevision = lessons.reduce(
      (latest, lesson) => (lesson.updatedAt > latest ? lesson.updatedAt : latest),
      lessons[0].updatedAt
    );
    await client.lesson.updateMany({
      where: { id: { in: lessons.map(({ id }) => id) }, tutorId: existingLesson.tutorId },
      data: {
        price: newPrice,
        paymentRemainderExpected: expected,
        updatedAt: nextLessonPaymentRevision(latestRevision),
      },
    });
  }

  return { updated: toUpdate.length };
};
