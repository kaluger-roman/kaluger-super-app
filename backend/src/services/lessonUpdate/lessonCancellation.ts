import { createHash } from "node:crypto";
import type { Lesson, Prisma } from "@prisma/client";
import { lockLessons } from "../../lib/lessonWriteTransaction";
import { prisma } from "../../lib/prisma";
import type { RefundCancellation } from "../../types";
import { LessonUpdateError, PaymentReceiptError } from "../../utils";
import { withPaymentSnapshot } from "../paymentLedger";
import {
  fromKopecks,
  lessonPaymentAmounts,
  movePaymentAllocations,
  nextLessonPaymentRevision,
  paymentRemainderAfterChange,
  projectLessonPayments,
} from "../paymentReceipts";
import { CANCELLATION_INCLUDE } from "./lessonUpdate.constants";
import type { UpdatedLesson } from "./lessonUpdate.types";

export const findNextUnpaidLesson = (
  tutorId: string,
  cancelledLesson: Lesson,
  client: Prisma.TransactionClient = prisma
) =>
  client.lesson.findFirst({
    where: {
      id: { not: cancelledLesson.id },
      tutorId,
      studentId: cancelledLesson.studentId,
      status: { in: ["SCHEDULED", "RESCHEDULED"] },
      isPaid: false,
      paymentAllocations: { none: {} },
      price: { equals: cancelledLesson.price },
      startTime: { gt: new Date() },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    include: { student: { select: { name: true } } },
  });

const cancellationProposal = async (
  lesson: Prisma.LessonGetPayload<{ include: typeof CANCELLATION_INCLUDE }>,
  tx: Prisma.TransactionClient,
  lockCandidate: boolean
) => {
  const { paymentAllocations: shares, tutorId } = lesson;
  const {
    grossKopecks: gross,
    refundedKopecks: refunded,
    netKopecks: remaining,
  } = lessonPaymentAmounts(lesson);
  const canTransfer =
    lesson.isPaid && lesson.studentId && lesson.paymentDate && (!refunded || remaining > 0);
  let next = canTransfer ? await findNextUnpaidLesson(tutorId, lesson, tx) : null;
  if (next && lockCandidate) {
    await lockLessons(tx, tutorId, [next.id]);
    // The status job can invalidate the candidate while waiting for its row.
    const current = await findNextUnpaidLesson(tutorId, lesson, tx);
    if (current?.id !== next.id)
      throw new PaymentReceiptError(409, "Урок для переноса изменился. Подтвердите отмену ещё раз");
    next = current;
  }
  const nextLesson = next
    ? {
        nextLessonId: next.id,
        nextLessonStartTime: next.startTime.toISOString(),
        nextLessonStudentName: next.student?.name ?? "",
      }
    : null;
  if (!refunded && shares.length <= 1) {
    const info =
      nextLesson && lesson.paymentDate
        ? {
            ...nextLesson,
            transferAmount: gross / 100,
            transferDate: lesson.paymentDate.toISOString(),
          }
        : null;
    return { next, info };
  }

  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        lesson.id,
        lesson.updatedAt,
        shares.map((share) => [
          share.id,
          share.receiptId,
          share.receipt.refundRevision,
          share.receipt.updatedAt,
        ]),
        gross,
        refunded,
        nextLesson,
        next?.updatedAt,
      ])
    )
    .digest("hex");
  const payments = [...shares]
    .sort(
      (left, right) =>
        left.receipt.receivedAt.getTime() - right.receipt.receivedAt.getTime() ||
        left.receiptId.localeCompare(right.receiptId)
    )
    .map((share) => ({
      receiptId: share.receiptId,
      amount: share.amount.toNumber(),
      date: share.hasPaymentDate ? share.receipt.receivedAt.toISOString() : null,
    }));
  if (!refunded) {
    return {
      next,
      info: {
        kind: "multiple" as const,
        revision,
        receivedAmount: gross / 100,
        payments,
        nextLesson,
      },
    };
  }
  return {
    next,
    info: {
      kind: "refund" as const,
      revision,
      receivedAmount: gross / 100,
      refundedAmount: refunded / 100,
      remainingAmount: remaining / 100,
      ...(shares.length > 1 && { payments }),
      nextLesson,
    },
  };
};

export const loadCancellationInfo = (tutorId: string, id: string) =>
  withPaymentSnapshot(async (tx) => {
    const lesson = await tx.lesson.findFirst({
      where: { id, tutorId },
      include: CANCELLATION_INCLUDE,
    });
    if (!lesson) throw new LessonUpdateError(404, "Урок не найден");
    if (lesson.status === "CANCELLED") throw new LessonUpdateError(409, "Урок уже отменён");
    return (await cancellationProposal(lesson, tx, false)).info;
  });

export const transferCancelledPayment = async (
  tx: Prisma.TransactionClient,
  lesson: UpdatedLesson,
  decision?: RefundCancellation
) => {
  if (lesson.status === "CANCELLED") {
    if (decision) throw new PaymentReceiptError(409, "Урок уже отменён");
    return false;
  }
  const { next, info } = await cancellationProposal(lesson, tx, true);
  if (info && "kind" in info) {
    if (!decision || decision.expectedRevision !== info.revision) {
      throw new PaymentReceiptError(409, "Проверьте поступления и подтвердите отмену урока");
    }
    if (decision.choice === "stay") return false;
    if (!next) throw new PaymentReceiptError(409, "Перенос оплаты на другой урок недоступен");
  } else if (decision) {
    throw new PaymentReceiptError(409, "Поступления изменились. Подтвердите отмену ещё раз");
  }
  if (!next) return false;

  const { grossKopecks, netKopecks } = lessonPaymentAmounts(lesson);
  const transfer = await tx.lesson.updateMany({
    where: {
      id: next.id,
      tutorId: lesson.tutorId,
      studentId: lesson.studentId,
      startTime: { gt: new Date() },
      price: lesson.price,
      isPaid: false,
      status: { in: ["SCHEDULED", "RESCHEDULED"] },
      paymentAllocations: { none: {} },
    },
    data: {
      isPaid: true,
      paymentDate: lesson.paymentDate,
      receivedAmount: fromKopecks(grossKopecks),
      paymentRemainderExpected: paymentRemainderAfterChange(
        true,
        next.price,
        netKopecks,
        lesson.paymentRemainderExpected
      ),
      updatedAt: nextLessonPaymentRevision(next.updatedAt),
    },
  });
  if (transfer.count !== 1)
    throw new PaymentReceiptError(409, "Урок для переноса изменился. Подтвердите отмену ещё раз");
  if (lesson.paymentAllocations.length > 0) {
    await movePaymentAllocations(tx, lesson.id, next);
    await projectLessonPayments(tx, lesson.tutorId, [next.id], { expectChangedAmount: false });
  }
  return true;
};
