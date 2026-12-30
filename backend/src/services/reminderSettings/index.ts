import { prisma } from "../../lib/prisma";
import type { ReminderSettingsDto, ReminderSettingsResponse } from "../../types";
import { cancelAllPendingReminders, recalculateRemindersForUser } from "../reminderScheduler";
import { SETTINGS_SELECT } from "./reminderSettings.constants";

export const getReminderSettings = async (userId: string): Promise<ReminderSettingsResponse> => {
  const query = { where: { userId }, select: SETTINGS_SELECT };
  const existing = await prisma.reminderSettings.findUnique(query);
  if (existing) return existing;
  await prisma.reminderSettings.createMany({ data: [{ userId }], skipDuplicates: true });
  return prisma.reminderSettings.findUniqueOrThrow(query);
};

export const updateReminderSettings = async (
  userId: string,
  {
    enabled,
    intervals,
    muteWhenInLesson,
    callNotificationsEnabled,
    newsNotificationsEnabled,
  }: ReminderSettingsDto
): Promise<ReminderSettingsResponse> => {
  const { previous, current } = await prisma.$transaction(async (tx) => {
    await tx.reminderSettings.createMany({ data: [{ userId }], skipDuplicates: true });
    // Serialize the read-modify-write so concurrent revocations count just once.
    const [previous] = await tx.$queryRaw<
      Pick<ReminderSettingsResponse, "enabled" | "intervals" | "newsNotificationsEnabled">[]
    >`
      SELECT "enabled", COALESCE("intervals", ARRAY[]::integer[]) AS "intervals", "newsNotificationsEnabled"
      FROM "reminder_settings" WHERE "userId" = ${userId} FOR UPDATE
    `;
    const needsInterval =
      (enabled !== undefined ||
        intervals !== undefined ||
        muteWhenInLesson !== undefined ||
        callNotificationsEnabled !== undefined) &&
      (enabled ?? previous.enabled) &&
      (intervals ?? previous.intervals).length === 0;
    const revoked = previous.newsNotificationsEnabled && newsNotificationsEnabled === false;
    const current = await tx.reminderSettings.update({
      where: { userId },
      data: {
        enabled,
        intervals: needsInterval ? [30] : intervals,
        muteWhenInLesson,
        callNotificationsEnabled,
        newsNotificationsEnabled,
        newsConsentVersion: revoked ? { increment: 1 } : undefined,
      },
      select: SETTINGS_SELECT,
    });
    return { previous, current };
  });

  if (previous.enabled && !current.enabled) {
    await cancelAllPendingReminders(userId);
  } else if (
    current.enabled &&
    (!previous.enabled ||
      current.intervals.length !== previous.intervals.length ||
      current.intervals.some((interval) => !previous.intervals.includes(interval)))
  ) {
    await recalculateRemindersForUser(userId);
  }
  return current;
};
