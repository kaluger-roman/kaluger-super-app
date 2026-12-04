import { toTutorLessonTaxView } from "../lessonTax";
import type { LessonTaxReadInput, StudentTaxReadInput } from "../lessonTax";

type TutorLessonReadInput = LessonTaxReadInput & { student: StudentTaxReadInput | null };

export const LESSON_PAYMENT_INCLUDE = {
  paymentAllocation: { select: { receiptId: true } },
} as const;

const toLessonStudentView = <T extends StudentTaxReadInput>({
  taxRule: _rule,
  taxRuleRevision: _revision,
  ...student
}: T) => student;

export const toTutorLessonView = <T extends TutorLessonReadInput>(lesson: T) => ({
  ...toTutorLessonTaxView(lesson, lesson.student),
  student: lesson.student ? toLessonStudentView(lesson.student) : null,
});

export const toLessonPaymentView = <
  T extends TutorLessonReadInput & { paymentAllocation: { receiptId: string } | null },
>({
  paymentAllocation,
  ...lesson
}: T) => ({ ...toTutorLessonView(lesson), paymentReceiptId: paymentAllocation?.receiptId ?? null });
