export type PaymentAttempt = { fingerprint: string; requestId: string };

export const resolvePaymentAttempt = (
  payload: object,
  previous: PaymentAttempt | null,
  requestId: string
): PaymentAttempt => {
  const fingerprint = JSON.stringify(payload);
  return previous?.fingerprint === fingerprint ? previous : { fingerprint, requestId };
};
