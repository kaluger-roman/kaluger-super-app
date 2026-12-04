import type { Lesson, Prisma } from "@prisma/client";
import { withLessonWriteTransaction } from "../lib/lessonWriteTransaction";
import { prisma } from "../lib/prisma";

export const scheduleRemindersForLesson = async (
  lessonId: string,
  { replaceExisting = false }: { replaceExisting?: boolean } = {}
) => {
  const owner = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { tutorId: true },
  });
  if (!owner) return;

  await withLessonWriteTransaction(owner.tutorId, async (tx) => {
    // Lock the lesson against independent status updates without blocking foreign-key checks.
    const [lesson] = await tx.$queryRaw<Pick<Lesson, "startTime" | "status" | "tutorId">[]>`
      SELECT "startTime", "status", "tutorId"
      FROM "lessons" WHERE "id" = ${lessonId} AND "tutorId" = ${owner.tutorId}
      FOR NO KEY UPDATE
    `;
    if (!lesson) return;
    if (replaceExisting) await cancelRemindersForLesson(lessonId, tx);
    if (lesson.status !== "SCHEDULED" && lesson.status !== "RESCHEDULED") return;
    const settings = await tx.reminderSettings.findUnique({
      where: { userId: lesson.tutorId },
    });
    if (!settings?.enabled || settings.intervals.length === 0) return;

    const active = await tx.scheduledReminder.findMany({
      where: { lessonId, status: { in: [...ACTIVE_REMINDER_STATUSES] } },
      select: { intervalMinutes: true },
    });
    const activeIntervals = new Set(active.map(({ intervalMinutes }) => intervalMinutes));
    const now = new Date();
    const reminders = settings.intervals
      .filter((interval) => !activeIntervals.has(interval))
      .map((intervalMinutes) => ({
        scheduledAt: new Date(lesson.startTime.getTime() - intervalMinutes * 60 * 1000),
        intervalMinutes,
        lessonId,
        userId: lesson.tutorId,
      }))
      .filter(({ scheduledAt }) => scheduledAt > now);
    if (reminders.length > 0) {
      await tx.scheduledReminder.createMany({ data: reminders, skipDuplicates: true });
    }
  });
};

// Любые ручки, которые "снимают" будущие напоминания, должны учитывать
// и `PENDING`, и `PROCESSING`. Если PROCESSING-запись (claim в процессе
// доставки) пропустить, watchdog в `processScheduledReminders` через
// 10 минут вернёт её в PENDING — а к этому моменту recalculate уже мог
// создать дубликат с тем же (lessonId, intervalMinutes), и watchdog
// упадёт с P2002 на partial unique index, парализуя cron.
export const ACTIVE_REMINDER_STATUSES = ["PENDING", "PROCESSING"] as const;

export const cancelRemindersForLesson = async (
  lessonId: string,
  db: Prisma.TransactionClient = prisma
) => {
  await db.scheduledReminder.updateMany({
    where: {
      lessonId,
      status: { in: [...ACTIVE_REMINDER_STATUSES] },
    },
    data: {
      status: "CANCELLED",
      claimedAt: null,
    },
  });
};

export const recalculateRemindersForUser = async (userId: string) => {
  const now = new Date();

  // Cancel + recreate atomically to avoid race conditions
  await withLessonWriteTransaction(userId, async (tx) => {
    // Отменяем и PENDING, и PROCESSING — иначе claim, который сейчас
    // доставляется в `processScheduledReminders`, останется в БД и
    // столкнётся с новой PENDING-записью при попытке watchdog'а вернуть
    // его в PENDING.
    await tx.scheduledReminder.updateMany({
      where: {
        userId,
        status: { in: [...ACTIVE_REMINDER_STATUSES] },
      },
      data: {
        status: "CANCELLED",
        claimedAt: null,
      },
    });

    // Read settings inside transaction to avoid stale data
    const settings = await tx.reminderSettings.findUnique({
      where: { userId },
    });

    if (!settings || !settings.enabled || settings.intervals.length === 0) return;

    // Get all future lessons with schedulable statuses
    const futureLessons = await tx.lesson.findMany({
      where: {
        tutorId: userId,
        status: { in: ["SCHEDULED", "RESCHEDULED"] },
        startTime: { gt: now },
      },
    });

    const reminders = [];

    for (const lesson of futureLessons) {
      for (const interval of settings.intervals) {
        const scheduledAt = new Date(lesson.startTime.getTime() - interval * 60 * 1000);

        // Skip if scheduledAt is in the past
        if (scheduledAt <= now) continue;

        reminders.push({
          scheduledAt,
          intervalMinutes: interval,
          lessonId: lesson.id,
          userId,
        });
      }
    }

    if (reminders.length > 0) {
      await tx.scheduledReminder.createMany({
        data: reminders,
      });
    }
  });
};

export const cancelAllPendingReminders = async (userId: string) => {
  await withLessonWriteTransaction(userId, async (tx) => {
    await tx.scheduledReminder.updateMany({
      where: {
        userId,
        status: { in: [...ACTIVE_REMINDER_STATUSES] },
      },
      data: {
        status: "CANCELLED",
        claimedAt: null,
      },
    });
  });
};
