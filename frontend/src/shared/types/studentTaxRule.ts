import type { LessonStatus, LessonType, Subject } from "./lesson";
import type { LessonTaxMode, LessonTaxSavedMode, StudentTaxRule } from "./lessonTax";

export type TaxRulePreviewPayment =
  | { kind: "unpaid" }
  | { kind: "single"; receivedAmount: number | null; paymentDate: string | null }
  | {
      kind: "receipt";
      receiptId: string;
      isStandalone?: boolean;
      receivedAmount: number;
      paymentDate: string;
      taxIndependent?: boolean;
    }
  | {
      kind: "receipts";
      receivedAmount: number;
      receipts: Array<{
        receiptId: string;
        isStandalone?: boolean;
        receivedAmount: number;
        paymentDate: string;
        taxIndependent: boolean;
      }>;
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

export type StudentTaxRuleSnapshot = {
  studentId: string;
  taxRule: StudentTaxRule;
  taxRuleRevision: number;
};

export type StudentTaxRulePreview = StudentTaxRuleSnapshot & {
  asOf: string;
  lessons: TaxRuleLesson[];
};

export type ConfirmStudentTaxRuleDto = {
  taxRule: LessonTaxMode;
  expectedRuleRevision: number;
  includePaid: boolean;
  resetExceptions: boolean;
  lessons: Pick<TaxRuleLesson, "id" | "revision">[];
  expectedChangedLessonCount: number;
  expectedAffectedPaymentCount: number;
};

export type ConfirmStudentTaxRuleResult = StudentTaxRuleSnapshot & {
  taxRule: LessonTaxMode;
  changedLessonIds: string[];
  changedLessonsUpdatedAt: string | null;
  affectedPaymentCount: number;
};
