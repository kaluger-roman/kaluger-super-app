import type { Lesson, LessonTaxChoice } from "@shared";

import { getLessonWithFormPayment, prepareFormData } from "./lessonForm.helpers";
import { canRecordLessonReceipt, lessonBalance } from "./paymentRefunds.helpers";
import type { EditorPaymentTerms } from "./paymentWizard.types";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

const isUnchanged = (value: unknown, initial: unknown) =>
  value instanceof Date && initial instanceof Date
    ? value.getTime() === initial.getTime()
    : value === initial;

export const rebaseLessonFormData = (
  current: LessonFormData,
  previous: Lesson,
  updated: Lesson
): LessonFormData => {
  const before = prepareFormData(previous);
  const latest = prepareFormData(updated);
  const merged = { ...latest };
  const keepEdit = <K extends keyof LessonFormData>(key: K) => {
    if (!isUnchanged(current[key], before[key])) merged[key] = current[key];
  };
  (Object.keys(current) as (keyof LessonFormData)[]).forEach(keepEdit);
  const { isPaid, paymentDate, receivedAmount } = latest;
  const paymentChanged =
    previous.isPaid !== updated.isPaid ||
    previous.price !== updated.price ||
    lessonBalance(previous).retained !== lessonBalance(updated).retained;
  return {
    ...merged,
    isPaid,
    paymentDate,
    receivedAmount,
    ...(paymentChanged && { paymentRemainderExpected: undefined }),
  };
};

export const canStageLessonReceipt = (lesson: Lesson, form: LessonFormData) => {
  const initial = prepareFormData(lesson);
  return (
    canRecordLessonReceipt(getLessonWithFormPayment(lesson, form)) &&
    lesson.studentId === (form.withoutStudent ? null : form.studentId) &&
    initial.isPaid === form.isPaid &&
    (!initial.isPaid ||
      (initial.receivedAmount === form.receivedAmount && initial.paymentDate === form.paymentDate))
  );
};

export const getEditorPaymentTerms = (
  lesson: Lesson,
  price: Lesson["price"],
  taxChoice: LessonTaxChoice | undefined
): EditorPaymentTerms => ({
  ...(price !== lesson.price && { price }),
  ...(taxChoice !== undefined && { taxChoice }),
});
