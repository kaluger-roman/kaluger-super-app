import type {
  IncomeLessonFields,
  PaymentReceipt,
  PaymentReceiptAllocation,
} from "./paymentReceipt";

export type IncomeHistoryEntry = IncomeLessonFields & {
  kind: "single";
  id: string;
  revision: string;
  lessonId: string;
  studentId: string | null;
  student: { name: string; archived: boolean } | null;
  prospectName: string | null;
  hasPaymentDate: boolean;
  paymentDate: string | null;
};

export type IncomeHistoryReceipt = PaymentReceipt;
export type IncomeHistoryAllocation = PaymentReceiptAllocation;
export type IncomeHistoryItem = IncomeHistoryEntry | IncomeHistoryReceipt;

export type IncomeHistoryRefund = {
  kind: "refund";
  id: string;
  receiptId: string;
  date: string;
  amount: number;
  studentId: string | null;
  studentName: string;
};

export type IncomeHistoryDay = {
  date: string;
  total: number;
  taxTotal: number | null;
  entries: (IncomeHistoryItem | IncomeHistoryRefund)[];
};

export type IncomeHistorySummary = {
  total: number;
  count: number;
  refundCount: number;
  refundTotal: number;
  netTotal: number;
  taxTotal: number | null;
  taxExemptTotal: number | null;
  commissionTotal: number | null;
};

export type IncomeHistoryPage = {
  nextCursor: string | null;
  remainingCount: number;
};

export type IncomeHistory = {
  summary: IncomeHistorySummary;
  days: IncomeHistoryDay[];
  page: IncomeHistoryPage;
};
