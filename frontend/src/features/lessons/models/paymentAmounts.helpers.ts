import type { PaymentDraft } from "./paymentDistribution.types";

const MAX_RECEIPT_KOPECKS = 999_999_999_999;
const MAX_SHARE_KOPECKS = 9_999_999_999;

export const getPaymentKopecks = (value: string): number => {
  const cleaned = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return 0;
  const amount = Math.round(Number(cleaned) * 100);
  return amount <= MAX_RECEIPT_KOPECKS ? amount : 0;
};

export const isValidPaymentShare = (value: string): boolean => {
  const amount = getPaymentKopecks(value);
  return amount > 0 && amount <= MAX_SHARE_KOPECKS;
};

export const getAllocationTotal = (draft: PaymentDraft): number =>
  draft.allocations.reduce((total, allocation) => total + getPaymentKopecks(allocation.amount), 0);

export const getPaymentDistributionBalance = (draft: PaymentDraft) => {
  const allocated = getAllocationTotal(draft);
  const amount = getPaymentKopecks(draft.amount);
  return {
    allocated,
    difference: amount - allocated,
    hasInvalidAmount:
      amount <= 0 ||
      draft.allocations.some((allocation) => !isValidPaymentShare(allocation.amount)),
  };
};

export const isPaymentDraftComplete = (draft: PaymentDraft): boolean => {
  const { difference, hasInvalidAmount } = getPaymentDistributionBalance(draft);
  return (
    Boolean(draft.date) && draft.allocations.length > 0 && !hasInvalidAmount && difference === 0
  );
};
