import { withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { LessonUpdateError } from "../../utils";
import { preserveDeletedAllocations } from "../paymentReceipts";
import { getRecurringLessonKey } from "../recurringHelpers";
import { ACTIVE_REMINDER_STATUSES } from "../reminderScheduler";

export const deleteLessons = (userId: string, id: string, deleteAllFuture: boolean) =>
  withLessonWriteTransaction(userId, async (tx) => {
    const existingLesson = await tx.lesson.findFirst({
      where: { id, tutorId: userId },
      include: { student: { select: { studentUser: { select: { id: true } } } } },
    });
    if (!existingLesson) throw new LessonUpdateError(404, "Урок не найден");

    const isSeries = deleteAllFuture && existingLesson.isRecurring && !!existingLesson.studentId;
    let deletedIds = [id];
    if (isSeries) {
      const baseKey = getRecurringLessonKey(existingLesson);
      const futureLessons = await tx.lesson.findMany({
        where: {
          tutorId: userId,
          studentId: existingLesson.studentId,
          subject: existingLesson.subject,
          lessonType: existingLesson.lessonType,
          isRecurring: true,
          status: { notIn: ["CANCELLED", "COMPLETED"] },
        },
      });
      deletedIds = futureLessons
        .filter((lesson) => getRecurringLessonKey(lesson) === baseKey)
        .map((lesson) => lesson.id);
    }

    if (deletedIds.length > 0) {
      await preserveDeletedAllocations(tx, userId, deletedIds);
      await tx.scheduledReminder.updateMany({
        where: { lessonId: { in: deletedIds }, status: { in: [...ACTIVE_REMINDER_STATUSES] } },
        data: { status: "CANCELLED", claimedAt: null },
      });
      await tx.lesson.deleteMany({ where: { tutorId: userId, id: { in: deletedIds } } });
    }
    return {
      deletedIds,
      studentUserId: existingLesson.student?.studentUser?.id ?? null,
      isSeries,
    };
  });
