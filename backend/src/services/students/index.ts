import type { ArchiveReason, Prisma } from "@prisma/client";
import { withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import { preserveDeletedPayments } from "../paymentReceipts";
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
    await preserveDeletedPayments(tx, tutorId, future);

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
    // Call recording also locks the student before a lesson.
    await tx.$queryRaw`
      SELECT "id" FROM "students" WHERE "id" = ${id} AND "tutorId" = ${tutorId} FOR UPDATE
    `;
    await preserveDeletedPayments(tx, tutorId, { student: { id, tutorId } });
    return tx.student.deleteMany({ where: { id, tutorId } });
  });
