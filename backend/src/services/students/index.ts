import type { ArchiveReason, Prisma } from "@prisma/client";
import { withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { preserveDeletedAllocations } from "../paymentReceipts";
import { ACTIVE_REMINDER_STATUSES } from "../reminderScheduler";

export const archiveStudentWithFutureLessons = (
  tutorId: string,
  id: string,
  archiveReason?: ArchiveReason,
  archiveComment?: string
) => {
  const now = new Date();
  return withLessonWriteTransaction(tutorId, async (tx) => {
    const existingStudent = await tx.student.findFirst({
      where: { id, tutorId },
      select: { id: true },
    });
    if (!existingStudent) return null;

    // Keep completed/cancelled future lessons and their historical status.
    const future: Prisma.LessonWhereInput = {
      tutorId,
      studentId: id,
      startTime: { gte: now },
      status: { notIn: ["COMPLETED", "CANCELLED"] },
    };
    const lessons = await tx.lesson.findMany({ where: future, select: { id: true } });
    await preserveDeletedAllocations(
      tx,
      tutorId,
      lessons.map((lesson) => lesson.id)
    );

    // Cancel pending reminders for future lessons before removing them.
    await tx.scheduledReminder.updateMany({
      where: { lesson: future, status: { in: [...ACTIVE_REMINDER_STATUSES] } },
      data: { status: "CANCELLED", claimedAt: null },
    });
    await tx.lesson.deleteMany({ where: future });

    return tx.student.update({
      where: { id, tutorId },
      data: {
        archived: true,
        archivedAt: now,
        archiveReason: archiveReason || null,
        archiveComment: archiveComment || null,
      },
    });
  });
};

export const deleteStudentWithLessons = (tutorId: string, id: string) =>
  withLessonWriteTransaction(tutorId, async (tx) => {
    const linked = await tx.paymentAllocation.findMany({
      where: { lessonId: { not: null }, receipt: { tutorId, studentId: id } },
      select: { lessonId: true },
    });
    await preserveDeletedAllocations(
      tx,
      tutorId,
      linked.flatMap(({ lessonId }) => (lessonId ? [lessonId] : []))
    );
    return tx.student.deleteMany({ where: { id, tutorId } });
  });
