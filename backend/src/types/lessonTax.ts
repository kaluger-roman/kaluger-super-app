import type { LessonStatus, LessonType, Subject } from "@prisma/client";

export type LessonTaxMode = "withTax" | "withoutTax";
export type StudentTaxRule = LessonTaxMode | "unset";
export type LessonTaxSource = "automatic" | "manual" | "legacy";
export type LessonTaxChoice = LessonTaxMode | "inherited";
export type LessonTaxSavedMode = { mode: LessonTaxMode; source: LessonTaxSource };

type TaxRulePreviewReceipt = {
  receiptId: string;
  isStandalone: boolean;
  receivedAmount: number;
  paymentDate: string;
  taxIndependent: boolean;
};

export type TaxRulePreviewPayment =
  | { kind: "unpaid" }
  | { kind: "single"; receivedAmount: number | null; paymentDate: string | null }
  | {
      kind: "receipt";
      receiptId: string;
      isStandalone: boolean;
      receivedAmount: number;
      paymentDate: string;
      taxIndependent?: boolean;
    }
  | {
      kind: "receipts";
      receivedAmount: number;
      receipts: TaxRulePreviewReceipt[];
    };

export type TaxRuleLesson = {
  id: string;
  revision: string;
  startTime: string;
  endTime: string;
  subject: Subject;
  lessonType: LessonType;
  status: LessonStatus;
  tax: LessonTaxSavedMode;
  payment: TaxRulePreviewPayment;
};

export type TaxRulePreview = {
  studentId: string;
  taxRule: StudentTaxRule;
  taxRuleRevision: number;
  asOf: string;
  lessons: TaxRuleLesson[];
};

export type SelectedTaxRuleLesson = { id: string; revision: string };

export type ConfirmTaxRuleRequest = {
  taxRule: LessonTaxMode;
  expectedRuleRevision: number;
  includePaid: boolean;
  resetExceptions: boolean;
  lessons: SelectedTaxRuleLesson[];
  expectedChangedLessonCount: number;
  expectedAffectedPaymentCount: number;
};

export type ConfirmTaxRuleResponse = {
  studentId: string;
  taxRule: LessonTaxMode;
  taxRuleRevision: number;
  changedLessonIds: string[];
  changedLessonsUpdatedAt: string | null;
  affectedPaymentCount: number;
};
