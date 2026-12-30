import type { Prisma } from "@prisma/client";
import {
  effectiveAllocationTax,
  explicitAllocationDate,
  PAYMENT_ALLOCATIONS_INCLUDE,
  refundedKopecks,
} from "../paymentReceipts";
import { toTutorLessonTaxView } from "../lessonTax";
import type { LessonTaxReadInput, StudentTaxReadInput } from "../lessonTax";

type TutorLessonReadInput = LessonTaxReadInput & { student: StudentTaxReadInput | null };

export const LESSON_PAYMENT_INCLUDE = PAYMENT_ALLOCATIONS_INCLUDE;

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
  paymentAllocations,
  ...lesson
}: T) => {
  const singleShare = paymentAllocations.length === 1 ? paymentAllocations[0] : null;
  const allocations = paymentAllocations.map((share) => ({
    allocationId: share.id,
    receiptId: share.receiptId,
    amount: share.amount.toNumber(),
    refundedAmount: refundedKopecks(share.refundAllocations) / 100,
    paymentDate: explicitAllocationDate(share),
    isTaxExempt: effectiveAllocationTax({ ...share, lesson }),
    taxIndependent: share.taxIndependent,
    isStandalone: share.receipt.isStandalone,
    refundRevision: share.receipt.refundRevision,
  }));
  allocations.sort(
    (a, b) =>
      (a.paymentDate?.getTime() ?? 0) - (b.paymentDate?.getTime() ?? 0) ||
      a.allocationId.localeCompare(b.allocationId)
  );

  return {
    ...toTutorLessonView(lesson),
    paymentAllocations: allocations,
    paymentReceiptId: singleShare?.receiptId ?? null,
    paymentReceiptStandalone: singleShare?.receipt.isStandalone ?? false,
    refundRevision: singleShare?.receipt.refundRevision ?? 0,
    refundedAmount:
      paymentAllocations.reduce((sum, share) => sum + refundedKopecks(share.refundAllocations), 0) /
      100,
  };
};
