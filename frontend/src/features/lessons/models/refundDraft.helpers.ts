import { toDateKey } from "@shared";
import type { CreatePaymentRefundDto, PaymentReceiptMutationResult } from "@shared";

import { getPaymentKopecks, isValidPaymentShare } from "./paymentAmounts.helpers";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import { getRefundBalance } from "./paymentRefunds.helpers";
import type {
  RefundConfirmationState,
  RefundDraft,
  RefundPayment,
  RefundShare,
  RefundShareChange,
  RefundSubmissionState,
  RefundTarget,
  RefundValidation,
} from "./paymentRefunds.types";

const inputAmount = (rubles: number) => String(rubles).replace(".", ",");

const selectedPart = (payment: RefundPayment, target: RefundTarget) =>
  target.lessonId
    ? payment.parts.find((part) => part.lessonId === target.lessonId)
    : payment.parts.length === 1
      ? payment.parts[0]
      : undefined;

export const fullBalance = (payment: RefundPayment) => ({
  amount: inputAmount(getRefundBalance(payment).available),
  shares: payment.parts.map((item) => inputAmount(item.amount)),
});

export const initialDraft = (payment: RefundPayment, target: RefundTarget): RefundDraft => {
  const part = selectedPart(payment, target);
  const balance = fullBalance(payment);
  return {
    ...balance,
    amount: part ? inputAmount(part.amount) : balance.amount,
    day: toDateKey(new Date()),
    distribute: !part,
  };
};

export const validateRefund = (
  payment: RefundPayment | null,
  target: RefundTarget | null,
  draft: RefundDraft | null
): RefundValidation | null => {
  if (!payment || !target || !draft) return null;
  const { amount, day, distribute } = draft;
  const activePart = distribute ? undefined : selectedPart(payment, target);
  const balance = getRefundBalance(payment);
  const available = activePart?.amount ?? balance.available;
  const returned = activePart
    ? (Math.round(activePart.received * 100) - Math.round(activePart.amount * 100)) / 100
    : balance.returned;
  const shares = activePart
    ? payment.parts.map((item) => (item.id === activePart.id ? amount : "0"))
    : draft.shares;
  const total = getPaymentKopecks(amount);
  const allocated = shares.reduce((sum, value) => sum + getPaymentKopecks(value), 0);
  const overLimit = total > Math.round(available * 100);
  const rows: RefundShare[] = payment.parts.map((part, index) => {
    const value = shares[index] ?? "";
    const share = getPaymentKopecks(value);
    const available = Math.round(part.amount * 100);
    return {
      ...part,
      index,
      value,
      returned: (Math.round(part.received * 100) - available) / 100,
      remaining: (available - share) / 100,
      invalid: share > available || !isValidPaymentShare(value, true),
    };
  });
  const hasInvalidShares = rows.some(({ invalid }) => invalid);
  const invalidDay =
    !day ||
    day < payment.paidOn ||
    day > toDateKey(new Date()) ||
    toDateKey(day + "T00:00:00") !== day;
  const invalid =
    invalidDay ||
    !total ||
    overLimit ||
    allocated !== total ||
    hasInvalidShares ||
    shares.length !== payment.parts.length;
  return {
    activePart,
    available,
    returned,
    shares,
    total,
    allocated,
    overLimit,
    hasInvalidShares,
    rows,
    difference: total - allocated,
    invalidDay,
    invalid,
  };
};

export const buildRefund = (
  payment: RefundPayment,
  target: RefundTarget,
  day: string,
  validation: RefundValidation
): Omit<CreatePaymentRefundDto, "requestId"> => ({
  id: payment.id,
  kind: payment.kind,
  expectedRevision: payment.revision,
  ...(target.lessonId && { lessonId: target.lessonId }),
  date: day,
  amountKopecks: validation.total,
  allocations: payment.parts.map((item, index) => ({
    allocationId: item.id,
    amountKopecks: getPaymentKopecks(validation.shares[index]),
  })),
});

export const prepareRefundSubmission = (
  { payment, target, draft, validation, previous, pending }: RefundSubmissionState,
  requestId: string
) => {
  if (!payment || !target || !draft || !validation || validation.invalid || pending) return null;
  const input = buildRefund(payment, target, draft.day, validation);
  const attempt = resolvePaymentAttempt(input, previous, requestId);
  return { attempt, command: { ...input, requestId: attempt.requestId } };
};

export const refundConfirmation = (
  { payment, target, attempt }: RefundConfirmationState,
  { params, result }: { params: CreatePaymentRefundDto; result: PaymentReceiptMutationResult }
) => {
  if (!payment || !target || attempt?.requestId !== params.requestId) return null;
  const part = payment.parts.find((item) => item.lessonId === target.lessonId);
  const allocated = params.allocations.find((item) => item.allocationId === part?.id);
  return {
    location: target.location,
    id: target.lessonId ?? result.receiptId,
    amount: params.amountKopecks / 100,
    date: params.date,
    lessonAmount: allocated ? allocated.amountKopecks / 100 : undefined,
  };
};

export const updateRefundShare = (draft: RefundDraft, { index, value }: RefundShareChange) => ({
  shares: draft.shares.map((share, i) => (i === index ? value : share)),
});
