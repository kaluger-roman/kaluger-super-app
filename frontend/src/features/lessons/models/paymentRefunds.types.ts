import type {
  IncomeHistoryItem,
  PaymentReceiptMutationResult,
  PaymentRefund,
  VoidPaymentRefundDto,
} from "@shared";

import type { PaymentAttempt } from "./paymentAttempt.helpers";

export type RefundPart = {
  id: string;
  lessonId: string | null;
  received: number;
  title: string;
  deleted: boolean;
  amount: number;
};

export type RefundPayment = {
  kind: "single" | "receipt";
  id: string;
  revision: string;
  student: string;
  paidOn: string;
  dateMissing: boolean;
  amount: number;
  parts: RefundPart[];
  records: PaymentRefund[];
};

export type RefundTarget = {
  kind: "single" | "receipt";
  id: string;
  location: "history" | "receipt" | "lesson" | "details" | "blocked";
  lessonId?: string;
  refundId?: string;
  fromReceipt?: boolean;
};

export type RefundDraft = {
  amount: string;
  shares: string[];
  day: string;
  distribute: boolean;
};

export type RefundConfirmation = {
  location: RefundTarget["location"];
  id: string;
  amount: number;
  date: string;
  lessonAmount?: number;
};

export type RefundRequest = { target: RefundTarget; source?: RefundPayment };
export type RefundResolution = { target: RefundTarget; payment: RefundPayment };
export type RefundFormInput = { payment: IncomeHistoryItem; location: "history" | "receipt" };
export type RefundDetailsInput = { receiptId: string; refundId: string; fromReceipt?: boolean };
export type RefundConflict = { target: RefundTarget; payment: RefundPayment | null };
export type RefundMutationSettlement = { requestId: string; result?: PaymentReceiptMutationResult };

export type RefundShare = RefundPart & {
  index: number;
  value: string;
  returned: number;
  remaining: number;
  invalid: boolean;
};
export type RefundShareChange = { index: number; value: string };
export type RefundValidation = {
  activePart?: RefundPart;
  available: number;
  returned: number;
  shares: string[];
  total: number;
  allocated: number;
  overLimit: boolean;
  hasInvalidShares: boolean;
  invalidDay: boolean;
  invalid: boolean;
  rows: RefundShare[];
  difference: number;
};
export type RefundSubmissionState = {
  payment: RefundPayment | null;
  target: RefundTarget | null;
  draft: RefundDraft | null;
  validation: RefundValidation | null;
  previous: PaymentAttempt | null;
  pending: boolean;
};
export type RefundConfirmationState = {
  payment: RefundPayment | null;
  target: RefundTarget | null;
  attempt: PaymentAttempt | null;
};

export type RefundDetailsStage = "payment" | "refund" | "confirm" | "done";
export type SelectedRefund = PaymentRefund & { parts: RefundPart[] };
export type VoidRefundCommand = { id: string; refundId: string; input: VoidPaymentRefundDto };
export type VoidRefundState = {
  selected: SelectedRefund | null;
  payment: RefundPayment | null;
  pending: boolean;
  stage: RefundDetailsStage;
  previous: string | null;
};
