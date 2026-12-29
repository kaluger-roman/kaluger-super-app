import type { Lesson, Prisma } from "@prisma/client";
import { PaymentReceiptError } from "../../utils";
import { MAX_RECEIPT_KOPECKS, RECEIPT_INCLUDE } from "./paymentReceipts.constants";
import {
  explicitAllocationDate,
  fromKopecks,
  legacyReceivedAmount,
  lessonPaymentAmounts,
  lessonPaymentSnapshot,
  loadOwnedLessonsForPayment,
  nextLessonPaymentRevision,
  paymentRemainderAfterChange,
} from "./paymentReceipts.helpers";

export const materializeLegacyPayment = (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lesson: Lesson
) => {
  const amount = legacyReceivedAmount(lesson);
  const receivedAt = lesson.paymentDate ?? lesson.startTime;
  return tx.paymentReceipt.create({
    data: {
      tutorId,
      studentId: lesson.studentId,
      prospectName: lesson.studentId === null ? lesson.prospectName : null,
      receivedAt,
      amount,
      isStandalone: true,
      allocations: {
        create: {
          ...lessonPaymentSnapshot(lesson),
          lessonId: lesson.id,
          amount,
          sourcePaymentDate: receivedAt,
          hasPaymentDate: lesson.paymentDate !== null,
        },
      },
    },
    include: RECEIPT_INCLUDE,
  });
};

export const prepareExistingPaymentsForTopup = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonIds: string[]
) => {
  const lessons = await tx.lesson.findMany({
    where: {
      id: { in: lessonIds },
      tutorId,
      paymentAllocations: { none: {} },
      isPaid: true,
    },
  });
  for (const lesson of lessons) {
    if (legacyReceivedAmount(lesson).gt(0)) await materializeLegacyPayment(tx, tutorId, lesson);
  }

  // A lesson's tax choice can be edited in the same transaction as the top-up.
  // Capture the effective mode of the earlier payments before applying that edit.
  const dependentLessons = await tx.lesson.findMany({
    where: {
      id: { in: lessonIds },
      tutorId,
      paymentAllocations: { some: { taxIndependent: false } },
    },
    select: { id: true, isTaxExempt: true },
  });
  for (const lesson of dependentLessons) {
    await tx.paymentAllocation.updateMany({
      where: { lessonId: lesson.id, taxIndependent: false },
      data: { isTaxExempt: lesson.isTaxExempt, taxIndependent: true },
    });
  }
};

type ProjectionOptions = {
  // Corrections of money already recorded can open a remainder. Refunds alone
  // preserve the tutor's existing agreement about the remainder.
  expectChangedAmount?: boolean;
  zeroPaymentDate?: Date | null;
  remainderOverride?: { lessonId: string; expected: boolean };
};

export const projectLessonPayments = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonIds: string[],
  { expectChangedAmount = true, zeroPaymentDate, remainderOverride }: ProjectionOptions = {}
) => {
  const lessons = await loadOwnedLessonsForPayment(tx, tutorId, [...new Set(lessonIds)]);
  for (const lesson of lessons) {
    const { paymentAllocations: shares } = lesson;
    const amounts = lessonPaymentAmounts(lesson);
    const grossKopecks = shares.length ? amounts.grossKopecks : 0;
    if (grossKopecks > MAX_RECEIPT_KOPECKS) {
      throw new PaymentReceiptError(409, "Общая сумма поступлений за урок слишком велика");
    }
    const isPaid = shares.length > 0 || zeroPaymentDate !== undefined;
    const paymentDate = shares.reduce<Date | null>((latest, share) => {
      const date = explicitAllocationDate(share);
      return date && (!latest || date > latest) ? date : latest;
    }, null);
    if (shares.length > 1) {
      // The old live-lesson flag is frozen exactly when a second receipt is linked.
      await tx.paymentAllocation.updateMany({
        where: { lessonId: lesson.id, taxIndependent: false },
        data: { isTaxExempt: lesson.isTaxExempt, taxIndependent: true },
      });
    }
    const expectRemainder =
      lesson.paymentRemainderExpected ||
      (expectChangedAmount &&
        (!lesson.isPaid || !legacyReceivedAmount(lesson).equals(fromKopecks(grossKopecks))));
    await tx.lesson.update({
      where: { id: lesson.id, tutorId },
      data: {
        isPaid,
        receivedAmount: isPaid ? fromKopecks(grossKopecks) : null,
        paymentDate: shares.length ? paymentDate : (zeroPaymentDate ?? null),
        paymentRemainderExpected: paymentRemainderAfterChange(
          isPaid,
          lesson.price,
          grossKopecks - amounts.refundedKopecks,
          remainderOverride?.lessonId === lesson.id ? remainderOverride.expected : expectRemainder
        ),
        updatedAt: nextLessonPaymentRevision(lesson.updatedAt),
      },
    });
  }
};
