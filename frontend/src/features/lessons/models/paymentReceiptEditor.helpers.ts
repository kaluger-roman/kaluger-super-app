import type { PaymentCandidate, PaymentReceipt, UpdatePaymentReceiptDto } from "@shared";

import { getPaymentKopecks } from "./paymentAmounts.helpers";
import type { PaymentDraft } from "./paymentDistribution.types";
import { toAllocationLesson } from "./paymentPresentation.helpers";

export const receiptToDraft = (receipt: PaymentReceipt): PaymentDraft => ({
  date: receipt.date,
  amount: String(receipt.receivedAmount),
  allocations: receipt.allocations.map((allocation) => ({
    lesson: toAllocationLesson(allocation),
    amount: String(allocation.receivedAmount),
  })),
});

export const buildReceiptUpdate = (
  receipt: PaymentReceipt,
  draft: PaymentDraft,
  added: PaymentCandidate[]
): Omit<UpdatePaymentReceiptDto, "requestId"> => ({
  expectedRevision: receipt.revision,
  date: draft.date,
  amountKopecks: getPaymentKopecks(draft.amount),
  allocations: draft.allocations.map(({ lesson, amount }) => {
    const candidate = added.find(({ id }) => id === lesson.id);
    const amountKopecks = getPaymentKopecks(amount);
    return candidate
      ? { lessonId: candidate.id, expectedUpdatedAt: candidate.updatedAt, amountKopecks }
      : { allocationId: lesson.id, amountKopecks };
  }),
});
