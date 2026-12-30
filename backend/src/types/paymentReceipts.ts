export type NewPaymentAllocation = {
  lessonId: string;
  expectedUpdatedAt: string;
  amountKopecks: number;
  isTaxExempt?: boolean;
};

export type ExistingPaymentAllocation = {
  allocationId: string;
  amountKopecks: number;
  isTaxExempt?: boolean;
};

export type CreatePaymentReceipt = {
  requestId: string;
  studentId: string | null;
  standalone?: boolean;
  date: string;
  amountKopecks: number;
  allocations: NewPaymentAllocation[];
};

export type VersionedPaymentReceipt = {
  requestId: string;
  expectedRevision: string;
};

export type EditPaymentReceipt = Omit<
  CreatePaymentReceipt,
  "studentId" | "standalone" | "allocations"
> &
  VersionedPaymentReceipt & {
    confirmDate?: boolean;
    allocations: Array<NewPaymentAllocation | ExistingPaymentAllocation>;
  };

export type MergePaymentReceipts = Omit<
  CreatePaymentReceipt,
  "studentId" | "standalone" | "allocations"
> & {
  sources: Array<{
    kind: "single" | "receipt";
    id: string;
    revision: string;
    amountKopecks: number;
  }>;
};

export type SplitPaymentReceipt = VersionedPaymentReceipt & {
  dates: Array<{ allocationId: string; date: string }>;
};

export type VoidPaymentReceipt = VersionedPaymentReceipt & { confirmedNoMoney: true };

export type CreatePaymentRefund = VersionedPaymentReceipt & {
  kind: "single" | "receipt";
  id: string;
  lessonId?: string;
  date: string;
  amountKopecks: number;
  allocations: Omit<ExistingPaymentAllocation, "isTaxExempt">[];
};

export type VoidPaymentRefund = VersionedPaymentReceipt & {
  confirmed: true;
};

export type RefundCancellation = {
  choice: "stay" | "transfer";
  expectedRevision: string;
};

export type PaymentReceiptResult = {
  receiptId: string;
  affectedLessonIds: string[];
};

export type SplitPaymentReceiptResult = {
  receiptIds: string[];
  affectedLessonIds: string[];
};
