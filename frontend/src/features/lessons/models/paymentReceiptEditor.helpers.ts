import { isAxiosError } from "axios";

import { isPaymentDateMissing } from "@shared";
import type { PaymentCandidate, PaymentReceipt, UpdatePaymentReceiptDto } from "@shared";

import { getPaymentKopecks } from "./paymentAmounts.helpers";
import type { PaymentDraft } from "./paymentDistribution.types";
import { toAllocationLesson } from "./paymentPresentation.helpers";

export const isPaymentReceiptConflict = (error: unknown) =>
  isAxiosError<{ code?: string }>(error) &&
  error.response?.status === 409 &&
  error.response.data?.code === "PAYMENT_RECEIPT_CONFLICT";

export const receiptToDraft = (receipt: PaymentReceipt): PaymentDraft => ({
  date: receipt.date,
  amount: String(receipt.receivedAmount),
  allocations: receipt.allocations.map((allocation) => ({
    lesson: toAllocationLesson(allocation),
    amount: String(allocation.receivedAmount),
  })),
});

export const canEditReceiptToZero = (
  receipt: PaymentReceipt | null,
  draft: PaymentDraft
): boolean => {
  if (
    !receipt?.isStandalone ||
    receipt.refunds.length ||
    receipt.allocations.length !== 1 ||
    draft.allocations.length !== 1
  )
    return false;
  const [allocation] = receipt.allocations;
  return allocation.lessonId !== null && draft.allocations[0].lesson.id === allocation.allocationId;
};

export const buildReceiptUpdate = (
  receipt: PaymentReceipt,
  draft: PaymentDraft,
  added: PaymentCandidate[],
  confirmDate = false
): Omit<UpdatePaymentReceiptDto, "requestId"> => ({
  expectedRevision: receipt.revision,
  date: draft.date,
  ...(confirmDate &&
    draft.date === receipt.date &&
    isPaymentDateMissing(receipt) && { confirmDate: true }),
  amountKopecks: getPaymentKopecks(draft.amount),
  allocations: draft.allocations.map(({ lesson, amount, taxOverride }) => {
    const candidate = added.find(({ id }) => id === lesson.id);
    const values = {
      amountKopecks: getPaymentKopecks(amount),
      ...(taxOverride !== undefined && { isTaxExempt: taxOverride }),
    };
    return candidate
      ? { lessonId: candidate.id, expectedUpdatedAt: candidate.updatedAt, ...values }
      : { allocationId: lesson.id, ...values };
  }),
});

export const refundEditError = (
  receipt: PaymentReceipt | null,
  draft: PaymentDraft
): string | null => {
  if (!receipt?.refunds.length) return null;
  if (receipt.refunds.some((refund) => refund.date < draft.date))
    return "Дата оплаты не может быть позже возврата.";
  const amounts = new Map(
    draft.allocations.map(({ lesson, amount }) => [lesson.id, getPaymentKopecks(amount)])
  );
  for (const allocation of receipt.allocations) {
    if (!allocation.refundedAmount) continue;
    const amount = amounts.get(allocation.allocationId);
    if (amount === undefined) return "Нельзя убрать урок, за который уже вернули деньги.";
    if (amount < Math.round(allocation.refundedAmount * 100))
      return "Сумма за урок не может быть меньше уже возвращённой.";
  }
  return null;
};
