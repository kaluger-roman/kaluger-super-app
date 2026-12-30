import { Prisma } from "@prisma/client";
import type { Lesson, PaymentAllocation } from "@prisma/client";
import { lockLessons } from "../../lib/lessonWriteTransaction";
import type { NewPaymentAllocation } from "../../types";
import { PaymentReceiptError } from "../../utils";
import {
  LESSON_NOT_FOUND,
  PAYMENT_ALLOCATIONS_INCLUDE,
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

const sumKopecks = (parts: readonly { amount: Prisma.Decimal }[]) =>
  parts.reduce((total, part) => total + part.amount.times(100).toNumber(), 0);

export const refundedKopecks = sumKopecks;

export const lessonPaymentSnapshot = (lesson: Lesson) => ({
  subject: lesson.subject,
  lessonType: lesson.lessonType,
  startTime: lesson.startTime,
  endTime: lesson.endTime,
  status: lesson.status,
  price: lesson.price,
  isTaxExempt: lesson.isTaxExempt,
});

export const effectiveAllocationTax = (share: {
  isTaxExempt: boolean;
  taxIndependent: boolean;
  lesson?: { isTaxExempt: boolean } | null;
}) => (share.taxIndependent ? share.isTaxExempt : (share.lesson?.isTaxExempt ?? share.isTaxExempt));

export const explicitAllocationDate = (share: {
  hasPaymentDate: boolean;
  receipt: { receivedAt: Date };
}) => (share.hasPaymentDate ? share.receipt.receivedAt : null);

export const legacyReceivedAmount = (
  lesson: Pick<Lesson, "isPaid" | "receivedAmount" | "price">
) => (lesson.isPaid ? (lesson.receivedAmount ?? lesson.price ?? fromKopecks(0)) : fromKopecks(0));

type LessonWithPaymentAmounts = Pick<Lesson, "price" | "isPaid" | "receivedAmount"> & {
  paymentAllocations: readonly {
    amount: Prisma.Decimal;
    refundAllocations: readonly { amount: Prisma.Decimal }[];
  }[];
};

export const lessonPaymentAmounts = (lesson: LessonWithPaymentAmounts) => {
  const { paymentAllocations } = lesson;
  const grossKopecks = paymentAllocations.length
    ? sumKopecks(paymentAllocations)
    : legacyReceivedAmount(lesson).times(100).toNumber();
  const refunded = paymentAllocations.reduce(
    (total, share) => total + refundedKopecks(share.refundAllocations),
    0
  );
  return { grossKopecks, refundedKopecks: refunded, netKopecks: grossKopecks - refunded };
};

// Both the lesson list and candidate picker use this before pagination in their
// read snapshot. The receipt is the source for linked lessons, including every refund.
export const loadUnderpaidLessonIds = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentId?: string
) => {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT lesson."id"
    FROM "lessons" AS lesson
    WHERE lesson."tutorId" = ${tutorId}
      ${studentId ? Prisma.sql`AND lesson."studentId" = ${studentId}` : Prisma.empty}
      AND lesson."price" > 0
      AND lesson."price" > COALESCE(
        (
          SELECT SUM(share."amount" - COALESCE((
            SELECT SUM(part."amount")
            FROM "payment_refund_allocations" AS part
            JOIN "payment_refunds" AS refund ON refund."id" = part."refundId"
            WHERE part."allocationId" = share."id" AND refund."voidedAt" IS NULL
          ), 0))
          FROM "payment_allocations" AS share
          WHERE share."lessonId" = lesson."id"
        ),
        CASE WHEN lesson."isPaid" THEN COALESCE(lesson."receivedAmount", lesson."price", 0) ELSE 0 END
      )
  `;
  return rows.map(({ id }) => id);
};

export const nextLessonPaymentRevision = (updatedAt: Date) =>
  new Date(Math.max(Date.now(), updatedAt.getTime() + 1));

export const paymentRemainderAfterChange = (
  isPaid: boolean,
  price: Prisma.Decimal | null,
  netKopecks: number,
  expected: boolean
) => Boolean(isPaid && price?.times(100).gt(netKopecks) && expected);

export const loadOwnedLessonsForPayment = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonIds: string[]
) => {
  await lockLessons(tx, tutorId, lessonIds);
  const lessons = await tx.lesson.findMany({
    where: { id: { in: lessonIds }, tutorId },
    include: PAYMENT_ALLOCATIONS_INCLUDE,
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
  studentId: string | null,
  allocations: readonly NewPaymentAllocation[],
  options: { skipVersionCheck?: boolean; editingLessonId?: string; receiptId?: string } = {}
) => {
  const lessons = await loadOwnedLessonsForPayment(
    tx,
    tutorId,
    allocations.map(({ lessonId }) => lessonId)
  );
  return lessons.map((lesson, index) => {
    const { netKopecks } = lessonPaymentAmounts(lesson);
    if (
      (!options.skipVersionCheck &&
        lesson.updatedAt.toISOString() !== allocations[index].expectedUpdatedAt) ||
      lesson.paymentAllocations.some((share) => share.receiptId === options.receiptId) ||
      (lesson.id !== options.editingLessonId &&
        (lesson.studentId !== studentId ||
          (studentId === null && !lesson.prospectName) ||
          lesson.status === "CANCELLED" ||
          !lesson.price?.times(100).gt(netKopecks)))
    ) {
      throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
    }
    const tax = allocations[index].isTaxExempt;
    return {
      lessonId: lesson.id,
      amount: fromKopecks(allocations[index].amountKopecks),
      ...lessonPaymentSnapshot(lesson),
      ...(tax !== undefined && { isTaxExempt: tax, taxIndependent: true }),
    };
  });
};

export const liveLessonIds = (allocations: readonly Pick<PaymentAllocation, "lessonId">[]) => [
  ...new Set(allocations.flatMap(({ lessonId }) => (lessonId ? [lessonId] : []))),
];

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
