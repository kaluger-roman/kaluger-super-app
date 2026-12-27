import { createHash } from "node:crypto";
import { withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import type { Prisma } from "@prisma/client";
import { PaymentReceiptError } from "../../utils";
import type { PaymentReceiptResult, SplitPaymentReceiptResult } from "../../types";
import type { PaymentOperationIdentity } from "./paymentReceipts.types";

export const makePaymentOperationIdentity = (
  tutorId: string,
  operationId: string,
  ...payload: unknown[]
): PaymentOperationIdentity => ({
  tutorId,
  operationId,
  requestHash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
});

export const findRecordedPaymentOperation = async (
  tx: Prisma.TransactionClient,
  { tutorId, operationId, requestHash }: PaymentOperationIdentity
): Promise<SplitPaymentReceiptResult | null> => {
  const operation = await tx.paymentOperation.findUnique({
    where: { tutorId_operationId: { tutorId, operationId } },
  });
  if (!operation) return null;
  if (operation.requestHash !== requestHash) {
    throw new PaymentReceiptError(409, "Операция с этим ключом уже была сохранена");
  }
  return { receiptIds: operation.receiptIds, affectedLessonIds: operation.affectedLessonIds };
};

export const rememberPaymentOperation = (
  tx: Prisma.TransactionClient,
  identity: PaymentOperationIdentity,
  result: SplitPaymentReceiptResult
) => tx.paymentOperation.create({ data: { ...identity, ...result } });

export const runPaymentOperation = (
  identity: PaymentOperationIdentity,
  execute: (tx: Prisma.TransactionClient) => Promise<SplitPaymentReceiptResult>
) =>
  withLessonWriteTransaction(identity.tutorId, async (tx) => {
    const recorded = await findRecordedPaymentOperation(tx, identity);
    if (recorded) return recorded;
    const result = await execute(tx);
    await rememberPaymentOperation(tx, identity, result);
    return result;
  });

export const singlePaymentResult = ({
  receiptIds,
  affectedLessonIds,
}: SplitPaymentReceiptResult): PaymentReceiptResult => ({
  receiptId: receiptIds[0],
  affectedLessonIds,
});
