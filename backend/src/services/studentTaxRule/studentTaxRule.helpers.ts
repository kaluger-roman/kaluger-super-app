import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { ConfirmTaxRuleRequest, TaxRuleLesson, TaxRulePreviewPayment } from "../../types";
import { StudentTaxRuleError } from "../../utils";
import { toSavedLessonTax } from "../lessonTax";
import { sumMoney } from "../paymentLedger";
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
  const { paymentAllocations, isPaid, receivedAmount, paymentDate } = lesson;
  const receipts = paymentAllocations.map(({ receipt, amount, taxIndependent }) => {
    if (receipt.tutorId !== lesson.tutorId || receipt.studentId !== lesson.studentId) {
      throw new Error("Payment receipt does not belong to the lesson's tutor and student");
    }
    return {
      receiptId: receipt.id,
      isStandalone: receipt.isStandalone,
      receivedAmount: amount.toNumber(),
      paymentDate: receipt.receivedAt.toISOString(),
      taxIndependent,
    };
  });
  if (receipts.length > 1) {
    return {
      kind: "receipts",
      receivedAmount: sumMoney(receipts.map(({ receivedAmount }) => receivedAmount)),
      receipts,
    };
  }
  if (receipts.length === 1) return { kind: "receipt", ...receipts[0] };
  if (!isPaid) return { kind: "unpaid" };
  return {
    kind: "single",
    receivedAmount: receivedAmount?.toNumber() ?? null,
    paymentDate: paymentDate?.toISOString() ?? null,
  };
};

const lessonRevision = (lesson: TaxRuleLessonRow): string => {
  const { paymentAllocations } = lesson;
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
        paymentAllocations.map((allocation) => [
          allocation.id,
          kopecks(allocation.amount),
          allocation.sourcePaymentDate,
          allocation.hasPaymentDate,
          allocation.isTaxExempt,
          allocation.taxIndependent,
          allocation.receipt.id,
          allocation.receipt.isStandalone,
          allocation.receipt.receivedAt,
          kopecks(allocation.receipt.amount),
        ]),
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

export const affectedPaymentKeys = ({ id, payment }: TaxRuleLesson): string[] => {
  if (payment.kind === "unpaid") return [];
  if (payment.kind === "single") return Number(payment.receivedAmount) > 0 ? [`single:${id}`] : [];

  const receipts = payment.kind === "receipts" ? payment.receipts : [payment];
  return receipts
    .filter(({ receivedAmount, taxIndependent }) => receivedAmount > 0 && !taxIndependent)
    .map(({ receiptId }) => `receipt:${receiptId}`);
};
