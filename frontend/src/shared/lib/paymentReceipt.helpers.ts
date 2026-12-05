import type { IncomeHistoryItem } from "../types";

export const isPaymentDateMissing = (payment: IncomeHistoryItem): boolean =>
  payment.kind === "single"
    ? !payment.hasPaymentDate
    : payment.allocations.length === 1 && payment.allocations[0].hasPaymentDate === false;
