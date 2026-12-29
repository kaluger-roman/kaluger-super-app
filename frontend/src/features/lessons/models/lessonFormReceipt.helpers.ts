import type { CreatePaymentReceiptDto, Lesson } from "@shared";

import {
  getFormRemainderExpectation,
  getLessonWithFormPayment,
  prepareSubmitData,
} from "./lessonForm.helpers";
import { getEditorPaymentTerms } from "./lessonFormDraft.helpers";
import type { LessonPaymentAttempt } from "./lessonFormReceipt.types";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import { hasLinkedPayment, lessonBalance } from "./paymentRefunds.helpers";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

export const prepareEditorReceiptSave = (
  pendingReceipt: CreatePaymentReceiptDto,
  previous: LessonPaymentAttempt | null,
  lesson: Lesson,
  formData: LessonFormData
) => {
  const data = prepareSubmitData(formData, { lesson, managedPayment: true, pendingReceipt });
  const { requestId, ...receipt } = pendingReceipt;
  const sequence = previous ? previous.sequence + 1 : 0;
  const resolved = resolvePaymentAttempt(
    { data, receipt },
    previous,
    sequence === 0 ? requestId : `${requestId}-${sequence}`
  );
  const attempt = previous && resolved === previous ? previous : { ...resolved, sequence };
  return {
    attempt,
    input: { lesson, data, paymentReceipt: { ...receipt, requestId: attempt.requestId } },
  };
};

export const getLessonPaymentPreview = (
  lesson: Lesson | undefined,
  form: LessonFormData,
  pending: CreatePaymentReceiptDto | null,
  pendingValid: boolean
) => {
  if (!lesson) return null;

  const base = getLessonWithFormPayment(lesson, form);
  const receipt = pendingValid ? pending : null;
  const projected = receipt ? getLessonWithFormPayment(lesson, form, receipt) : base;
  const balance = lessonBalance(projected);
  const showExpectation = projected.isPaid && balance.remaining > 0;
  return {
    base,
    balance,
    linked: hasLinkedPayment(lesson),
    hasPendingReceipt: receipt !== null,
    editorTerms: getEditorPaymentTerms(lesson, base.price, form.taxChoice),
    showExpectation,
    expectsRemainder: showExpectation && getFormRemainderExpectation(lesson, form, receipt),
  };
};
