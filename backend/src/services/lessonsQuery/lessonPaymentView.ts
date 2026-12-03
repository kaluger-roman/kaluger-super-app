export const LESSON_PAYMENT_INCLUDE = {
  paymentAllocation: { select: { receiptId: true } },
} as const;

export const toLessonPaymentView = <T extends { paymentAllocation: { receiptId: string } | null }>({
  paymentAllocation,
  ...lesson
}: T) => ({ ...lesson, paymentReceiptId: paymentAllocation?.receiptId ?? null });
