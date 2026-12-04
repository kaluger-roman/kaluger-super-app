import { toDateKey } from "@shared";
import type { CreatePaymentReceiptDto, Lesson, PaymentCandidate } from "@shared";

import { getPaymentKopecks } from "./paymentAmounts.helpers";
import type { PaymentDraft } from "./paymentDistribution.types";
import { toAnchorCandidate, toPaymentLesson } from "./paymentPresentation.helpers";
import type { LessonPaymentEntry, PaymentWizardEntry } from "./paymentWizard.types";
import { toReceivedAmountInput } from "./receivedAmount.helpers";

export const needsPaymentAnchorRefresh = (lesson: Lesson) =>
  Boolean(lesson.taxUpdatedAt && lesson.taxUpdatedAt > lesson.updatedAt);

export const defaultSinglePayment = (lesson: Lesson) => ({
  date: toDateKey(lesson.paymentDate ?? lesson.startTime),
  amount: toReceivedAmountInput(lesson.price),
});

export const refreshSinglePayment = (
  single: ReturnType<typeof defaultSinglePayment>,
  previous: Lesson,
  updated: Lesson
) => {
  const before = defaultSinglePayment(previous);
  const after = defaultSinglePayment(updated);
  return {
    date: single.date === before.date ? after.date : single.date,
    amount: single.amount === before.amount ? after.amount : single.amount,
  };
};

export const preparePaymentDraft = (
  current: PaymentDraft,
  lessons: PaymentCandidate[],
  defaultDate: string,
  enteredAmount?: string
): PaymentDraft => {
  if (
    lessons.length === current.allocations.length &&
    lessons.every((lesson, index) => lesson.id === current.allocations[index].lesson.id)
  ) {
    return current;
  }
  const hasDraft = current.allocations.length > 0;
  return {
    date: hasDraft ? current.date : defaultDate,
    amount: hasDraft
      ? current.amount
      : (enteredAmount ??
        String(lessons.reduce((total, lesson) => total + Math.round(lesson.price * 100), 0) / 100)),
    allocations: lessons.map((lesson) => ({
      lesson: toPaymentLesson(lesson),
      amount:
        current.allocations.find(({ lesson: previous }) => previous.id === lesson.id)?.amount ??
        String(lesson.price),
    })),
  };
};

export const buildReceiptInput = (
  studentId: string,
  draft: PaymentDraft,
  lessons: PaymentCandidate[]
): Omit<CreatePaymentReceiptDto, "requestId"> => ({
  studentId,
  date: draft.date,
  amountKopecks: getPaymentKopecks(draft.amount),
  allocations: lessons.map((lesson, index) => ({
    lessonId: lesson.id,
    expectedUpdatedAt: lesson.updatedAt,
    amountKopecks: getPaymentKopecks(draft.allocations[index].amount),
  })),
});

export const updatePaymentAnchor = (
  entry: PaymentWizardEntry | null,
  lesson: Lesson
): LessonPaymentEntry | undefined => {
  if (
    entry?.kind !== "lesson" ||
    entry.lesson.id !== lesson.id ||
    entry.lesson.updatedAt >= lesson.updatedAt ||
    (entry.lesson.taxUpdatedAt !== undefined && entry.lesson.taxUpdatedAt > lesson.updatedAt)
  )
    return undefined;
  const canGroup =
    !lesson.isPaid &&
    lesson.status !== "CANCELLED" &&
    Number(lesson.price) > 0 &&
    entry.groupStudentId === lesson.studentId;
  return { ...entry, lesson, groupStudentId: canGroup ? lesson.studentId : null };
};

export const refreshDraftAnchor = (draft: PaymentDraft, lesson: Lesson): PaymentDraft => ({
  ...draft,
  allocations: draft.allocations.map((allocation) =>
    allocation.lesson.id === lesson.id
      ? { ...allocation, lesson: toPaymentLesson(toAnchorCandidate(lesson)) }
      : allocation
  ),
});
