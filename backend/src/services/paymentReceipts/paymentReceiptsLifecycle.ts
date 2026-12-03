import type { Lesson, Prisma } from "@prisma/client";
import { lockLessons } from "../../lib/lessonWriteTransaction";
import { loadStudentAllocations } from "../commission";
import { lessonPaymentSnapshot } from "./paymentReceipts.helpers";

export const movePaymentAllocation = (
  tx: Prisma.TransactionClient,
  lessonId: string,
  recipient: Lesson
) =>
  tx.paymentAllocation.update({
    where: { lessonId },
    data: { lessonId: recipient.id, ...lessonPaymentSnapshot(recipient) },
  });

// Called inside the deletion transaction before the lesson foreign key becomes null.
export const preserveDeletedAllocations = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonIds: string[]
) => {
  if (lessonIds.length === 0) return;
  await lockLessons(tx, tutorId, lessonIds);
  const allocations = await tx.paymentAllocation.findMany({
    where: { lessonId: { in: lessonIds }, receipt: { tutorId } },
    include: { lesson: true },
  });
  const studentIds = [
    ...new Set(allocations.flatMap(({ lesson }) => (lesson?.studentId ? [lesson.studentId] : []))),
  ];
  const commission = await loadStudentAllocations(tutorId, studentIds, tx);
  const allocationsByStudent = new Map(
    commission.map(({ student, allocation }) => [student.id, allocation])
  );

  for (const { id, lesson } of allocations) {
    if (!lesson) continue;
    const credit = lesson.studentId
      ? allocationsByStudent.get(lesson.studentId)?.creditByLessonId.get(lesson.id)
      : undefined;
    await tx.paymentAllocation.update({
      where: { id },
      data: {
        ...lessonPaymentSnapshot(lesson),
        deletedCommissionCredit: credit?.state === "FACT" ? credit.amount : null,
      },
    });
  }
};
