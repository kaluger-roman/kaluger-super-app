import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { ConfirmTaxRuleRequest, TaxRuleLesson, TaxRulePreviewPayment } from "../../types";
import { StudentTaxRuleError } from "../../utils";
import { toSavedLessonTax } from "../lessonTax";
import { TAX_RULE_STUDENT_SELECT } from "./studentTaxRule.constants";
import type { TaxRuleLessonRow } from "./studentTaxRule.types";

export const requireTaxRuleStudent = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentId: string
) => {
  const student = await tx.student.findFirst({
    where: { id: studentId, tutorId },
    select: TAX_RULE_STUDENT_SELECT,
  });
  if (!student) throw new StudentTaxRuleError(404, "Ученик не найден");
  return student;
};

export const taxRuleConflict = () =>
  new StudentTaxRuleError(
    409,
    "Правило или выбранные уроки изменились. Обновите список и проверьте выбор."
  );

const kopecks = (amount: Prisma.Decimal | null) => amount?.mul(100).toNumber() ?? null;

const paymentView = (lesson: TaxRuleLessonRow): TaxRulePreviewPayment => {
  const { paymentAllocation, isPaid, receivedAmount, paymentDate } = lesson;
  if (paymentAllocation) {
    const { receipt, amount } = paymentAllocation;
    if (receipt.tutorId !== lesson.tutorId || receipt.studentId !== lesson.studentId) {
      throw new Error("Payment receipt does not belong to the lesson's tutor and student");
    }
    return {
      kind: "receipt",
      receiptId: receipt.id,
      isStandalone: receipt.isStandalone,
      receivedAmount: amount.toNumber(),
      paymentDate: receipt.receivedAt.toISOString(),
    };
  }
  if (!isPaid) return { kind: "unpaid" };
  return {
    kind: "single",
    receivedAmount: receivedAmount?.toNumber() ?? null,
    paymentDate: paymentDate?.toISOString() ?? null,
  };
};

const lessonRevision = (lesson: TaxRuleLessonRow): string => {
  const { paymentAllocation } = lesson;
  return createHash("sha256")
    .update(
      JSON.stringify([
        lesson.id,
        lesson.tutorId,
        lesson.studentId,
        lesson.subject,
        lesson.lessonType,
        lesson.startTime,
        lesson.endTime,
        lesson.status,
        lesson.updatedAt,
        lesson.isTaxExempt,
        lesson.taxSource,
        lesson.isPaid,
        lesson.paymentDate,
        kopecks(lesson.receivedAmount),
        paymentAllocation && [
          paymentAllocation.id,
          kopecks(paymentAllocation.amount),
          paymentAllocation.sourcePaymentDate,
          paymentAllocation.receipt.id,
          paymentAllocation.receipt.isStandalone,
          paymentAllocation.receipt.receivedAt,
          kopecks(paymentAllocation.receipt.amount),
        ],
      ])
    )
    .digest("base64url");
};

export const toTaxRuleLesson = (lesson: TaxRuleLessonRow): TaxRuleLesson => ({
  id: lesson.id,
  revision: lessonRevision(lesson),
  startTime: lesson.startTime.toISOString(),
  endTime: lesson.endTime.toISOString(),
  subject: lesson.subject,
  lessonType: lesson.lessonType,
  status: lesson.status,
  tax: toSavedLessonTax(lesson),
  payment: paymentView(lesson),
});

export const canSelectTaxRuleLesson = (
  lesson: TaxRuleLesson,
  { includePaid, resetExceptions }: ConfirmTaxRuleRequest
) =>
  (includePaid || lesson.payment.kind === "unpaid") &&
  (resetExceptions || lesson.tax.source !== "manual");

export const positivePaymentKey = ({ id, payment }: TaxRuleLesson): string | null => {
  if (payment.kind === "unpaid" || !(Number(payment.receivedAmount) > 0)) return null;
  return payment.kind === "receipt" ? `receipt:${payment.receiptId}` : `single:${id}`;
};
