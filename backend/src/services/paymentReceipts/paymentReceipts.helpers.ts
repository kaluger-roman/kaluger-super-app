import { Prisma } from "@prisma/client";
import type { Lesson, PaymentAllocation } from "@prisma/client";
import { lockLessons } from "../../lib/lessonWriteTransaction";
import type { NewPaymentAllocation } from "../../types";
import { PaymentReceiptError } from "../../utils";
import {
  LESSON_NOT_FOUND,
  PAYMENT_CONFLICT,
  RECEIPT_INCLUDE,
  RECEIPT_NOT_FOUND,
} from "./paymentReceipts.constants";
import { makePaymentReceiptRevision } from "./paymentReceiptsRevision";

export const requireMatchingAllocationSum = (total: number, shares: readonly number[]) => {
  const allocated = shares.reduce((sum, amount) => sum + amount, 0);
  if (allocated !== total) {
    throw new PaymentReceiptError(400, "Сумма долей должна совпадать с суммой поступления");
  }
};

export const fromKopecks = (amount: number) => new Prisma.Decimal(amount).dividedBy(100);

export const refundedKopecks = (parts: readonly { amount: Prisma.Decimal }[]) =>
  parts.reduce((total, part) => total + part.amount.times(100).toNumber(), 0);

export const lessonPaymentSnapshot = (lesson: Lesson) => ({
  subject: lesson.subject,
  lessonType: lesson.lessonType,
  startTime: lesson.startTime,
  endTime: lesson.endTime,
  status: lesson.status,
  price: lesson.price,
  isTaxExempt: lesson.isTaxExempt,
});

export const loadOwnedLessonsForPayment = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonIds: string[]
) => {
  await lockLessons(tx, tutorId, lessonIds);
  const lessons = await tx.lesson.findMany({
    where: { id: { in: lessonIds }, tutorId },
    include: { paymentAllocation: { select: { id: true } } },
  });
  const byId = new Map(lessons.map((lesson) => [lesson.id, lesson]));
  return lessonIds.map((id) => {
    const lesson = byId.get(id);
    if (!lesson) throw new PaymentReceiptError(404, LESSON_NOT_FOUND);
    return lesson;
  });
};

export const loadNewAllocations = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentId: string,
  allocations: readonly NewPaymentAllocation[],
  options: { skipVersionCheck?: boolean; editingLessonId?: string } = {}
) => {
  const lessons = await loadOwnedLessonsForPayment(
    tx,
    tutorId,
    allocations.map(({ lessonId }) => lessonId)
  );
  return lessons.map((lesson, index) => {
    if (
      (!options.skipVersionCheck &&
        lesson.updatedAt.toISOString() !== allocations[index].expectedUpdatedAt) ||
      lesson.isPaid ||
      lesson.paymentAllocation ||
      (lesson.id !== options.editingLessonId &&
        (lesson.studentId !== studentId || lesson.status === "CANCELLED" || !lesson.price?.gt(0)))
    ) {
      throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
    }
    return {
      lessonId: lesson.id,
      amount: fromKopecks(allocations[index].amountKopecks),
      ...lessonPaymentSnapshot(lesson),
    };
  });
};

export const setProjectedPayment = (
  tx: Prisma.TransactionClient,
  tutorId: string,
  id: string | null,
  paymentDate: Date | null,
  receivedAmount: Prisma.Decimal
) =>
  id
    ? tx.lesson.update({
        where: { id, tutorId },
        data: { isPaid: true, paymentDate, receivedAmount },
      })
    : Promise.resolve(null);

export const liveLessonIds = (allocations: readonly Pick<PaymentAllocation, "lessonId">[]) =>
  allocations.flatMap(({ lessonId }) => (lessonId ? [lessonId] : []));

export const clearProjectedPayments = (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessons: string[]
) =>
  tx.lesson.updateMany({
    where: { id: { in: lessons }, tutorId },
    data: { isPaid: false, paymentDate: null, receivedAmount: null },
  });

const lookupOwnedReceipt = (tx: Prisma.TransactionClient, tutorId: string, receiptId: string) =>
  tx.paymentReceipt.findFirst({
    where: { id: receiptId, tutorId },
    include: RECEIPT_INCLUDE,
  });

export const loadVersionedReceipt = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  receiptId: string,
  expectedRevision: string
) => {
  const found = await lookupOwnedReceipt(tx, tutorId, receiptId);
  if (!found) throw new PaymentReceiptError(404, RECEIPT_NOT_FOUND);

  const linked = liveLessonIds(found.allocations);
  await lockLessons(tx, tutorId, linked);
  const receipt = linked.length === 0 ? found : await lookupOwnedReceipt(tx, tutorId, receiptId);
  if (!receipt || makePaymentReceiptRevision(receipt) !== expectedRevision) {
    throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
  }
  return receipt;
};

export const capDeletedCredit = (credit: Prisma.Decimal | null, amount: Prisma.Decimal) =>
  credit ? Prisma.Decimal.min(credit, amount) : null;
