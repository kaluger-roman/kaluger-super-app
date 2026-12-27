import type { Prisma } from "@prisma/client";
import type { CreatePaymentRefund } from "../../types";
import { PaymentReceiptError } from "../../utils";
import {
  fromKopecks,
  lessonPaymentSnapshot,
  loadOwnedLessonsForPayment,
  RECEIPT_INCLUDE,
  PAYMENT_CONFLICT,
  refundedKopecks,
} from "../paymentReceipts";
import type { ReceiptForMutation } from "../paymentReceipts";

export const distributeRefund = (receipt: ReceiptForMutation, command: CreatePaymentRefund) => {
  const shares = new Map(
    receipt.allocations.map((item) => {
      const key = command.kind === "single" ? item.lessonId : item.id;
      return [
        key,
        {
          ...item,
          available: item.amount.times(100).toNumber() - refundedKopecks(item.refundAllocations),
        },
      ] as const;
    })
  );
  if (
    command.lessonId &&
    ![...shares.values()].some((item) => item.lessonId === command.lessonId && item.available > 0)
  ) {
    throw new PaymentReceiptError(
      409,
      "За этот урок больше нет доступной суммы возврата. Обновите оплату"
    );
  }
  return command.allocations.flatMap(({ allocationId, amountKopecks }) => {
    const share = shares.get(allocationId);
    if (!share) throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
    if (amountKopecks > share.available) {
      throw new PaymentReceiptError(
        409,
        "Сумма возврата превышает остаток за урок. Проверьте распределение"
      );
    }
    return amountKopecks > 0
      ? [{ allocationId: share.id, amount: fromKopecks(amountKopecks) }]
      : [];
  });
};

export const materializeSingle = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  command: CreatePaymentRefund
) => {
  const [lesson] = await loadOwnedLessonsForPayment(tx, tutorId, [command.id]);
  if (
    !lesson.isPaid ||
    !lesson.receivedAmount?.gt(0) ||
    lesson.paymentAllocation ||
    lesson.updatedAt.toISOString() !== command.expectedRevision
  ) {
    throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
  }
  const receivedAt = lesson.paymentDate ?? lesson.startTime;
  return tx.paymentReceipt.create({
    data: {
      tutorId,
      studentId: lesson.studentId,
      prospectName: lesson.studentId === null ? lesson.prospectName : null,
      receivedAt,
      amount: lesson.receivedAmount,
      isStandalone: true,
      allocations: {
        create: {
          ...lessonPaymentSnapshot(lesson),
          lessonId: lesson.id,
          amount: lesson.receivedAmount,
          sourcePaymentDate: receivedAt,
          hasPaymentDate: lesson.paymentDate !== null,
        },
      },
    },
    include: RECEIPT_INCLUDE,
  });
};
