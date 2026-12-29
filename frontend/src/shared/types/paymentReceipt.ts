import type { LessonStatus, LessonType, Subject } from "./lesson";

export type IncomeHistoryTax =
  | { kind: "TAXED"; amount: number; rate: number }
  | { kind: "OUTSIDE_PERIODS" }
  | { kind: "EXEMPT" };

export type IncomeLessonFields = {
  lessonId: string | null;
  subject: Subject;
  lessonType: LessonType;
  lessonStartTime: string;
  lessonEndTime: string;
  lessonStatus: LessonStatus;
  price: number;
  receivedAmount: number;
  tax: IncomeHistoryTax | null;
  commissionCredit: number | null;
};

export type PaymentReceiptAllocation = IncomeLessonFields & {
  allocationId: string;
  hasPaymentDate?: boolean;
  refundedAmount: number;
  isTaxExempt: boolean;
  taxIndependent: boolean;
  lessonPaymentCount?: number;
};

export type PaymentReceipt = {
  kind: "receipt";
  id: string;
  revision: string;
  studentId: string | null;
  student: { name: string; archived: boolean } | null;
  studentName: string;
  date: string;
  receivedAmount: number;
  allocations: PaymentReceiptAllocation[];
  isStandalone: boolean;
  refunds: PaymentRefund[];
};

export type PaymentCandidate = {
  id: string;
  subject: Subject;
  lessonType: LessonType;
  startTime: string;
  endTime: string;
  status: LessonStatus;
  price: number;
  receivedAmount: number;
  refundedAmount: number;
  remainingAmount: number;
  isTaxExempt: boolean;
  updatedAt: string;
};

export type PaymentCandidateMode = "before" | "after" | "month";

export type PaymentCandidatesQuery = {
  studentId: string;
  reference: string;
  mode: PaymentCandidateMode;
  month?: string;
  cursor?: string;
  anchorLessonId?: string;
};

export type PaymentCandidatesPage = {
  lessons: PaymentCandidate[];
  nextCursor: string | null;
  total: number;
};

export type NewPaymentAllocationDto = {
  lessonId: string;
  expectedUpdatedAt: string;
  amountKopecks: number;
  isTaxExempt?: boolean;
};

export type CreatePaymentReceiptDto = {
  requestId: string;
  studentId: string | null;
  standalone?: boolean;
  date: string;
  amountKopecks: number;
  allocations: NewPaymentAllocationDto[];
};

export type MergePaymentReceiptDto = {
  requestId: string;
  date: string;
  amountKopecks: number;
  sources: {
    kind: "single" | "receipt";
    id: string;
    revision: string;
    amountKopecks: number;
  }[];
};

export type ReceiptVersionedCommand = {
  requestId: string;
  expectedRevision: string;
};

export type UpdatePaymentReceiptDto = ReceiptVersionedCommand & {
  date: string;
  confirmDate?: boolean;
  amountKopecks: number;
  allocations: (
    NewPaymentAllocationDto | { allocationId: string; amountKopecks: number; isTaxExempt?: boolean }
  )[];
};

export type SplitPaymentReceiptDto = ReceiptVersionedCommand & {
  dates: { allocationId: string; date: string }[];
};

export type VoidPaymentReceiptDto = ReceiptVersionedCommand & { confirmedNoMoney: true };

export type PaymentReceiptMutationResult = { receiptId: string; affectedLessonIds: string[] };

export type SplitPaymentReceiptResult = { receiptIds: string[]; affectedLessonIds: string[] };

export type PaymentRefund = {
  id: string;
  date: string;
  amount: number;
  allocations: { allocationId: string; amount: number }[];
};

export type CreatePaymentRefundDto = ReceiptVersionedCommand & {
  kind: "single" | "receipt";
  id: string;
  lessonId?: string;
  date: string;
  amountKopecks: number;
  allocations: { allocationId: string; amountKopecks: number }[];
};

export type VoidPaymentRefundDto = ReceiptVersionedCommand & { confirmed: true };
