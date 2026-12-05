import { withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { LessonUpdateError } from "../../utils";
import { preserveDeletedPayments } from "../paymentReceipts";
import {
  clearRecurringOrigin,
  getRecurringLessonKey,
  getRecurringLessonTemplate,
  getRecurringTemplateStart,
} from "../recurringHelpers";
import { ACTIVE_REMINDER_STATUSES } from "../reminderScheduler";

export const deleteLessons = (userId: string, id: string, deleteAllFuture: boolean) =>
  withLessonWriteTransaction(userId, async (tx) => {
    const existingLesson = await tx.lesson.findFirst({
      where: { id, tutorId: userId },
      include: { student: { select: { studentUser: { select: { id: true } } } } },
    });
    if (!existingLesson) throw new LessonUpdateError(404, "Урок не найден");

    const isSeries =
      deleteAllFuture &&
      existingLesson.isRecurring &&
      Boolean(existingLesson.studentId) &&
      !existingLesson.recurringOriginalUnknown;
    let deletedIds = [id];
    if (isSeries) {
      const baseKey = getRecurringLessonKey(
        existingLesson,
        getRecurringTemplateStart(existingLesson)
      );
      const { subject, lessonType } = getRecurringLessonTemplate(existingLesson);
      const futureLessons = await tx.lesson.findMany({
        where: {
          tutorId: userId,
          studentId: existingLesson.studentId,
          isRecurring: true,
          status: { not: "COMPLETED" },
        },
      });
      deletedIds = futureLessons
        .filter((lesson) => {
          if (lesson.status === "CANCELLED") return false;
          return (
            lesson.id === id ||
            (!lesson.recurringOriginalStartTime &&
              !lesson.recurringOriginalUnknown &&
              lesson.subject === subject &&
              lesson.lessonType === lessonType &&
              getRecurringLessonKey(lesson) === baseKey)
          );
        })
        .map((lesson) => lesson.id);

      const deleted = new Set(deletedIds);
      const hasRegularAnchor = futureLessons.some(
        (lesson) =>
          !deleted.has(lesson.id) &&
          lesson.status === "SCHEDULED" &&
          !lesson.recurringOriginalStartTime &&
          !lesson.recurringOriginalUnknown &&
          getRecurringLessonKey(lesson) === baseKey
      );
      const retainedMoves = futureLessons.filter((lesson) => {
        if (!lesson.recurringOriginalStartTime || deleted.has(lesson.id)) return false;
        if (getRecurringLessonKey(lesson, getRecurringTemplateStart(lesson)) !== baseKey) {
          return false;
        }
        if (!hasRegularAnchor) return true;
        const template = getRecurringLessonTemplate(lesson);
        return template.subject === subject && template.lessonType === lessonType;
      });
      if (retainedMoves.length > 0) {
        await tx.lesson.updateMany({
          where: { tutorId: userId, id: { in: retainedMoves.map(({ id }) => id) } },
          data: { isRecurring: false, ...clearRecurringOrigin, legacySeriesTaxExempt: null },
        });
      }
    }

    if (deletedIds.length > 0) {
      await preserveDeletedPayments(tx, userId, { id: { in: deletedIds } });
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
