import type { Lesson, LessonTaxChoice } from "@shared";

import type { PaymentAllocation } from "./paymentDistribution.types";

export type LessonPaymentChange = (
  lessonId: string,
  isPaid: boolean,
  paymentDate?: string,
  receivedAmount?: number
) => void;

export type EditorPaymentTerms = { price?: Lesson["price"]; taxChoice?: LessonTaxChoice };

export type LessonPaymentEntry = {
  kind: "lesson";
  lesson: Lesson;
  groupStudentId: string | null;
  onPaymentChange?: LessonPaymentChange;
  deferReceipt?: boolean;
  receiptAvailable?: boolean;
  editorTerms?: EditorPaymentTerms;
  invalidated?: boolean;
};

export type SinglePaymentDraft = {
  date: string;
  amount: string;
  amountEdited?: boolean;
  taxOverride?: boolean;
};

export type PaymentWizardEntry = LessonPaymentEntry | { kind: "reports"; reference: string };
export type PaymentWizardStep = "single" | "student" | "pick" | "distribute";

export type ReceiptShareDraft = Pick<PaymentAllocation, "amount" | "taxOverride"> & {
  lesson: Pick<Lesson, "id" | "updatedAt">;
};
