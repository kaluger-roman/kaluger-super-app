import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { lockLessons } from "../../lib/lessonWriteTransaction";
import { loadStudentAllocations } from "../commission";
import { effectiveAllocationTax, lessonPaymentSnapshot } from "./paymentReceipts.helpers";

export const preserveDeletedPayments = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  deleting: Prisma.LessonWhereInput
) => {
  const where: Prisma.LessonWhereInput = {
    tutorId,
    AND: [deleting],
    OR: [
      { paymentAllocations: { some: { receipt: { tutorId } } } },
      {
        paymentAllocations: { none: {} },
        isPaid: true,
        // Startup reconciliation can fill a paid lesson without the tutor lock.
        OR: [{ receivedAmount: null }, { receivedAmount: { gt: 0 } }],
      },
    ],
  };
  const candidates = await tx.lesson.findMany({ where, select: { id: true } });
  const lessonIds = candidates.map(({ id }) => id);
  if (lessonIds.length === 0) return;
  await lockLessons(tx, tutorId, lessonIds);
  // The status job can make a lesson ineligible for archival while acquiring its lock.
  const lessons = await tx.lesson.findMany({
    where: { ...where, id: { in: lessonIds } },
    include: {
      paymentAllocations: {
        where: { receipt: { tutorId } },
        select: { id: true, isTaxExempt: true, taxIndependent: true },
      },
    },
  });
  const studentIds = [
    ...new Set(lessons.flatMap(({ studentId }) => (studentId ? [studentId] : []))),
  ];
  // Student updates can change the commission outside the tutor lock.
  if (studentIds.length > 0) {
    await tx.$queryRaw`
      SELECT "id" FROM "students"
      WHERE "tutorId" = ${tutorId} AND "id" IN (${Prisma.join(studentIds)})
      ORDER BY "id" FOR NO KEY UPDATE
    `;
  }
  const commission = await loadStudentAllocations(tutorId, studentIds, tx);
  const allocationsByStudent = new Map(
    commission.map(({ student, allocation }) => [student.id, allocation])
  );

  const receipts: Prisma.PaymentReceiptCreateManyInput[] = [];
  const shares: Prisma.PaymentAllocationCreateManyInput[] = [];
  for (const lesson of lessons) {
    const {
      id,
      studentId,
      prospectName,
      receivedAmount,
      paymentDate,
      startTime,
      paymentAllocations,
    } = lesson;
    const commissionAllocation = studentId ? allocationsByStudent.get(studentId) : undefined;
    const snapshot = lessonPaymentSnapshot(lesson);

    if (paymentAllocations.length) {
      for (const allocation of paymentAllocations) {
        const credit = commissionAllocation?.creditByAllocationId.get(allocation.id);
        await tx.paymentAllocation.update({
          where: { id: allocation.id },
          data: {
            ...snapshot,
            isTaxExempt: effectiveAllocationTax({ ...allocation, lesson }),
            deletedCommissionCredit: credit?.state === "FACT" ? credit.amount : null,
            deletedLessonPaymentCount: paymentAllocations.length,
          },
        });
      }
    } else if (receivedAmount?.gt(0)) {
      const credit = commissionAllocation?.creditByLessonId.get(id);
      const receiptId = randomUUID();
      const receivedAt = paymentDate ?? startTime;
      receipts.push({
        id: receiptId,
        tutorId,
        studentId,
        prospectName: studentId === null ? prospectName : null,
        receivedAt,
        amount: receivedAmount,
      });
      shares.push({
        ...snapshot,
        deletedCommissionCredit: credit?.state === "FACT" ? credit.amount : null,
        deletedLessonPaymentCount: 1,
        receiptId,
        lessonId: id,
        amount: receivedAmount,
        sourcePaymentDate: receivedAt,
        hasPaymentDate: paymentDate !== null,
      });
    }
  }
  if (receipts.length === 0) return;
  await tx.paymentReceipt.createMany({ data: receipts });
  await tx.paymentAllocation.createMany({ data: shares });
};
