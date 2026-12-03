export type NewPaymentAllocation = {
  lessonId: string;
  expectedUpdatedAt: string;
  amountKopecks: number;
};

export type ExistingPaymentAllocation = {
  allocationId: string;
  amountKopecks: number;
};

export type CreatePaymentReceipt = {
  requestId: string;
  studentId: string;
  date: string;
  amountKopecks: number;
  allocations: NewPaymentAllocation[];
};

export type VersionedPaymentReceipt = {
  requestId: string;
  expectedRevision: string;
};

export type EditPaymentReceipt = Omit<CreatePaymentReceipt, "studentId" | "allocations"> &
  VersionedPaymentReceipt & {
    allocations: Array<NewPaymentAllocation | ExistingPaymentAllocation>;
  };

export type MergePaymentReceipts = Omit<CreatePaymentReceipt, "studentId" | "allocations"> & {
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

export type PaymentReceiptResult = {
  receiptId: string;
  affectedLessonIds: string[];
};

export type SplitPaymentReceiptResult = {
  receiptIds: string[];
  affectedLessonIds: string[];
};
