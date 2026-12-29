import type { Lesson } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { CreatePaymentRefund, IncomeHistoryReceiptDto } from "../../../types";
import type { PaymentTutor } from "./fixtures";

export const refundPath = "/payment-receipts/refunds";
export const paid = {
  isPaid: true,
  receivedAmount: 1000,
  paymentDate: new Date("2020-11-25T13:00:00Z"),
};

export const singleRefund = (lesson: Lesson, amountKopecks = 30000): CreatePaymentRefund => ({
  kind: "single",
  id: lesson.id,
  lessonId: lesson.id,
  requestId: randomUUID(),
  expectedRevision: lesson.updatedAt.toISOString(),
  date: "2020-12-05",
  amountKopecks,
  allocations: [{ allocationId: lesson.id, amountKopecks }],
});

export const getReceipt = async (
  tutor: PaymentTutor,
  id: string
): Promise<IncomeHistoryReceiptDto> =>
  (await tutor.get(`/payment-receipts/${id}`).expect(200)).body;

export const storedRefund = (
  receipt: IncomeHistoryReceiptDto,
  amounts: number[]
): CreatePaymentRefund => ({
  kind: "receipt",
  id: receipt.id,
  requestId: randomUUID(),
  expectedRevision: receipt.revision,
  date: "2020-12-05",
  amountKopecks: amounts.reduce((sum, n) => sum + n, 0),
  allocations: amounts.map((amountKopecks, index) => ({
    allocationId: receipt.allocations[index].allocationId,
    amountKopecks,
  })),
});
