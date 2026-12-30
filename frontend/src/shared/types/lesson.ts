import type { LessonTaxChoice, LessonTaxMode, LessonTaxSavedMode } from "./lessonTax";
import type { ContactMethod, Student } from "./student";

export type LessonStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED" | "RESCHEDULED" | "IN_PROGRESS";

export type Subject = "MATHEMATICS" | "PHYSICS";

export type LessonType = "EGE" | "OGE" | "OLYMPICS" | "SCHOOL";

export type CommissionCreditState = "FACT" | "FORECAST";

// One credit per lesson: either already counted (FACT) or a forecast only.
export type CommissionCredit = {
  amount: number;
  state: CommissionCreditState;
};

export type LessonPaymentAllocation = {
  allocationId: string;
  receiptId: string;
  amount: number;
  refundedAmount: number;
  paymentDate: string | null;
  isTaxExempt: boolean;
  taxIndependent: boolean;
  isStandalone: boolean;
  refundRevision: number;
};

export type Lesson = {
  id: string;
  subject: Subject;
  lessonType: LessonType;
  description?: string;
  startTime: string;
  endTime: string;
  price?: number;
  receivedAmount?: number | null;
  refundedAmount?: number;
  refundRevision?: number;
  isPaid: boolean;
  paymentDate?: string;
  paymentReceiptId?: string | null;
  paymentReceiptStandalone?: boolean;
  paymentAllocations?: LessonPaymentAllocation[];
  paymentRemainderExpected?: boolean;
  isTaxExempt?: boolean;
  tax?: LessonTaxSavedMode;
  // The client may know the tax change before reloading the rest of the lesson.
  taxUpdatedAt?: string;
  inheritedTaxMode?: LessonTaxMode;
  inheritedTaxRuleRevision?: number | null;
  isShiftedRecurringOccurrence?: boolean;
  isHomeworkSentByTeacher?: boolean;
  homework?: string;
  notes?: string;
  grade?: number;
  status: LessonStatus;
  isRecurring?: boolean;
  commissionCredit?: CommissionCredit | null;
  createdAt: string;
  updatedAt: string;
  studentId: string | null;
  prospectName?: string | null;
  prospectPhone?: string | null;
  prospectContactMethod?: ContactMethod | null;
  student?: Pick<
    Student,
    | "id"
    | "name"
    | "phone"
    | "contactMethod"
    | "parentPhone"
    | "parentContactMethod"
    | "archived"
    | "archivedAt"
    | "archiveReason"
    | "archiveComment"
    | "studentUser"
  >;
};

export type CreatedLesson = Lesson & { firstTaxExceptionSkipped?: true };

type LessonTaxWriteFields =
  | { taxChoice?: LessonTaxChoice; isTaxExempt?: never }
  | { isTaxExempt?: boolean; taxChoice?: never };

type LessonWriteFields = {
  subject: Subject;
  lessonType: LessonType;
  description?: string;
  startTime: string;
  endTime: string;
  price?: number;
  studentId?: string;
  prospectName?: string;
  prospectPhone?: string;
  prospectContactMethod?: ContactMethod;
  homework?: string;
  notes?: string;
  isRecurring?: boolean;
};

export type CreateLessonDto = LessonWriteFields & LessonTaxWriteFields;

export type UpdateLessonDto = Partial<
  Omit<LessonWriteFields, "description" | "homework" | "notes">
> &
  LessonTaxWriteFields & {
    // Explicit null clears a text field on the server: `undefined` is dropped
    // during JSON serialization, and Prisma treats a missing field as "no
    // change" — a cleared note would silently survive the update.
    description?: string | null;
    homework?: string | null;
    notes?: string | null;
    isPaid?: boolean;
    paymentDate?: string;
    receivedAmount?: number;
    expectedPaymentUpdatedAt?: string;
    paymentRemainderExpected?: boolean;
    isHomeworkSentByTeacher?: boolean;
    grade?: number;
    status?: LessonStatus;
    refundCancellation?: { choice: RefundCancellationChoice; expectedRevision: string };
  };

export type RefundCancellationChoice = "stay" | "transfer";

type NextLesson = {
  nextLessonId: string;
  nextLessonStartTime: string;
  nextLessonStudentName: string;
};

type CancellationPayment = { receiptId: string; amount: number; date: string | null };

export type RefundCancellationInfo = {
  kind: "refund";
  revision: string;
  receivedAmount: number;
  refundedAmount: number;
  remainingAmount: number;
  payments?: CancellationPayment[];
  nextLesson: NextLesson | null;
};

export type MultiplePaymentCancellationInfo = {
  kind: "multiple";
  revision: string;
  receivedAmount: number;
  payments: CancellationPayment[];
  nextLesson: NextLesson | null;
};

export type LessonCancellationInfo =
  | (NextLesson & { transferAmount: number; transferDate: string })
  | RefundCancellationInfo
  | MultiplePaymentCancellationInfo
  | null;
