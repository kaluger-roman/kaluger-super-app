import type { Prisma } from "@prisma/client";
import { refundedKopecks } from "../paymentReceipts";
import { toTutorLessonTaxView } from "../lessonTax";
import type { LessonTaxReadInput, StudentTaxReadInput } from "../lessonTax";

type TutorLessonReadInput = LessonTaxReadInput & { student: StudentTaxReadInput | null };

export const LESSON_PAYMENT_INCLUDE = {
  paymentAllocation: {
    select: {
      receiptId: true,
      receipt: { select: { refundRevision: true, isStandalone: true } },
      refundAllocations: { where: { refund: { voidedAt: null } }, select: { amount: true } },
    },
  },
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
  T extends TutorLessonReadInput &
    Prisma.LessonGetPayload<{ select: typeof LESSON_PAYMENT_INCLUDE }>,
>({
  paymentAllocation,
  ...lesson
}: T) => ({
  ...toTutorLessonView(lesson),
  paymentReceiptId: paymentAllocation?.receiptId ?? null,
  paymentReceiptStandalone: paymentAllocation?.receipt.isStandalone ?? false,
  refundRevision: paymentAllocation?.receipt.refundRevision ?? 0,
  refundedAmount: paymentAllocation
    ? refundedKopecks(paymentAllocation.refundAllocations) / 100
    : 0,
});
