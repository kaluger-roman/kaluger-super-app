import type { Prisma } from "@prisma/client";
import { withLessonWriteTransaction } from "../lib/lessonWriteTransaction";
import { prisma } from "../lib/prisma";
import { automaticLessonTax } from "./lessonTax";
import {
  getRecurringLessonTemplate,
  getRecurringTemplateStart,
  groupRecurringLessonsByPattern,
} from "./recurringHelpers";
import type { CronScope, LessonSlot } from "../types";
import { truncateToMinute } from "../utils/time";

// Module-level guard prevents two ticks (manual trigger overlapping the
// nightly cron, or restart in the middle of a run) from racing on the
// same slots. Same pattern as backupRunning in services/backup/backup.ts.
let recurringRunning = false;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const SCHEDULED_RECURRING = {
  isRecurring: true,
  recurringOriginalUnknown: false,
  OR: [
    { status: "SCHEDULED" },
    { status: "RESCHEDULED", recurringOriginalStartTime: { not: null } },
  ],
} as const satisfies Prisma.LessonWhereInput;

const overlaps = (slots: LessonSlot[], start: Date, end: Date): boolean =>
  slots.some((s) => s.startTime < end && s.endTime > start);

const extendTutorRecurringLessons = (tutorId: string, now: Date, horizon: Date) =>
  withLessonWriteTransaction(tutorId, async (tx) => {
    const recurring = await tx.lesson.findMany({
      where: { tutorId, ...SCHEDULED_RECURRING },
      include: { student: { select: { taxRule: true } } },
    });
    if (recurring.length === 0) return 0;

    const lessonGroups = groupRecurringLessonsByPattern(recurring);
    const regularAnchors = groupRecurringLessonsByPattern(
      recurring.filter(({ recurringOriginalStartTime }) => recurringOriginalStartTime === null)
    );
    const legacyAnchors = groupRecurringLessonsByPattern(
      recurring.filter(({ legacySeriesTaxExempt }) => legacySeriesTaxExempt !== null)
    );
    const tutorSlots = await tx.lesson.findMany({
      where: { tutorId, status: { not: "CANCELLED" }, endTime: { gt: now } },
      select: { startTime: true, endTime: true },
    });
    const lessonsToCreate: Prisma.LessonCreateManyInput[] = [];

    for (const [pattern, lastLesson] of lessonGroups) {
      const legacySeriesTaxExempt = legacyAnchors.get(pattern)?.legacySeriesTaxExempt ?? null;
      const tax = automaticLessonTax(lastLesson.student?.taxRule ?? null, legacySeriesTaxExempt);
      const anchorStart = getRecurringTemplateStart(lastLesson).getTime();
      const { durationMs, ...template } = getRecurringLessonTemplate(
        regularAnchors.get(pattern) ?? lastLesson
      );
      const weeks = lastLesson.recurringOriginalStartTime
        ? Math.max(1, Math.floor((now.getTime() - anchorStart) / WEEK_MS) + 1)
        : 1;
      let currentStart = truncateToMinute(new Date(anchorStart + weeks * WEEK_MS));
      let currentEnd = truncateToMinute(new Date(anchorStart + weeks * WEEK_MS + durationMs));

      while (currentStart <= horizon) {
        if (!overlaps(tutorSlots, currentStart, currentEnd)) {
          lessonsToCreate.push({
            ...template,
            startTime: currentStart,
            endTime: currentEnd,
            ...tax,
            legacySeriesTaxExempt,
            isRecurring: true,
            tutorId,
            studentId: lastLesson.studentId,
            status: "SCHEDULED",
          });
          tutorSlots.push({ startTime: currentStart, endTime: currentEnd });
        }

        currentStart = truncateToMinute(new Date(currentStart.getTime() + WEEK_MS));
        currentEnd = truncateToMinute(new Date(currentEnd.getTime() + WEEK_MS));
      }
    }

    if (lessonsToCreate.length === 0) return 0;
    const { count } = await tx.lesson.createMany({ data: lessonsToCreate });
    return count;
  });

export const processRecurringLessons = async (scope?: CronScope) => {
  if (recurringRunning) {
    console.log("Skipping recurring lessons run: previous tick still active");
    return;
  }
  recurringRunning = true;

  try {
    console.log("Processing recurring lessons...");

    const tutors = await prisma.lesson.findMany({
      where: {
        ...SCHEDULED_RECURRING,
        ...(scope && { tutorId: { in: scope.tutorIds } }),
      },
      select: { tutorId: true },
      distinct: ["tutorId"],
    });

    if (tutors.length === 0) {
      console.log("No recurring lessons found");
      return;
    }

    const now = new Date();
    const horizon = new Date(now);
    horizon.setMonth(horizon.getMonth() + 3);
    let createdCount = 0;
    const failures: unknown[] = [];
    for (const { tutorId } of tutors) {
      try {
        createdCount += await extendTutorRecurringLessons(tutorId, now, horizon);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length)
      throw new AggregateError(failures, "Recurring lessons failed for some tutors");

    console.log(`Created ${createdCount} new recurring lessons`);
    return createdCount;
  } catch (error) {
    console.error("Error processing recurring lessons:", error);
    throw error;
  } finally {
    recurringRunning = false;
  }
};
