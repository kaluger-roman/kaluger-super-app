import type { Prisma } from "@prisma/client";
import type { CreatePaymentRefund } from "../../types";
import { PaymentReceiptError, toDateKeyInTimezone } from "../../utils";
import {
  fromKopecks,
  liveLessonIds,
  loadVersionedReceipt,
  makePaymentOperationIdentity,
  projectLessonPayments,
  receiptInstant,
  runPaymentOperation,
  singlePaymentResult,
} from "../paymentReceipts";
import { distributeRefund, materializeSingle } from "./paymentRefunds.helpers";
import type { RefundOperation } from "./paymentRefunds.types";

const createRefund = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  timezone: string,
  command: CreatePaymentRefund
) => {
  const receipt =
    command.kind === "single"
      ? await materializeSingle(tx, tutorId, command)
      : await loadVersionedReceipt(tx, tutorId, command.id, command.expectedRevision);
  if (
    command.date < toDateKeyInTimezone(receipt.receivedAt, timezone) ||
    command.date > toDateKeyInTimezone(new Date(), timezone)
  ) {
    throw new PaymentReceiptError(400, "Укажите дату возврата со дня оплаты по сегодня");
  }
  const parts = distributeRefund(receipt, command);
  await tx.paymentReceipt.update({
    where: { id: receipt.id, tutorId },
    data: {
      refundRevision: { increment: 1 },
      refunds: {
        create: {
          refundedAt: receiptInstant(command.date, timezone, [receipt.receivedAt]),
          amount: fromKopecks(command.amountKopecks),
          allocations: { createMany: { data: parts } },
        },
      },
    },
  });
  return receipt;
};

const voidRefund = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  { receiptId, refundId, payload }: Extract<RefundOperation, { kind: "void-refund" }>
) => {
  const receipt = await loadVersionedReceipt(tx, tutorId, receiptId, payload.expectedRevision);
  const refund = await tx.paymentRefund.findUnique({
    where: { id: refundId, receiptId },
    select: { voidedAt: true },
  });
  if (!refund) throw new PaymentReceiptError(404, "Возврат не найден");
  if (refund.voidedAt) throw new PaymentReceiptError(409, "Этот возврат уже исключён");
  await tx.paymentReceipt.update({
    where: { id: receiptId, tutorId },
    data: {
      refundRevision: { increment: 1 },
      refunds: { update: { where: { id: refundId }, data: { voidedAt: new Date() } } },
    },
  });
  return receipt;
};

export const runRefundOperation = async (
  tutorId: string,
  timezone: string,
  action: RefundOperation
) => {
  const identity = makePaymentOperationIdentity(
    tutorId,
    action.payload.requestId,
    action,
    timezone
  );
  const result = await runPaymentOperation(identity, async (tx) => {
    const receipt =
      action.kind === "refund"
        ? await createRefund(tx, tutorId, timezone, action.payload)
        : await voidRefund(tx, tutorId, action);
    const lessonIds = liveLessonIds(receipt.allocations);
    await projectLessonPayments(tx, tutorId, lessonIds, { expectChangedAmount: false });
    return { receiptIds: [receipt.id], affectedLessonIds: lessonIds };
  });
  return singlePaymentResult(result);
};
