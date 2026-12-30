import { toDateKey } from "@shared";
import type {
  CreatePaymentReceiptDto,
  Lesson,
  PaymentCandidate,
  PaymentCandidatesPage,
} from "@shared";

import { getPaymentKopecks } from "./paymentAmounts.helpers";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import type { PaymentAttempt } from "./paymentAttempt.helpers";
import type { PaymentAllocation, PaymentDraft, PaymentLesson } from "./paymentDistribution.types";
import { toAnchorCandidate, toPaymentLesson } from "./paymentPresentation.helpers";
import { canRecordLessonReceipt, lessonBalance } from "./paymentRefunds.helpers";
import type {
  LessonPaymentEntry,
  PaymentWizardEntry,
  PaymentWizardStep,
  ReceiptShareDraft,
  SinglePaymentDraft,
} from "./paymentWizard.types";
import { toReceivedAmountInput } from "./receivedAmount.helpers";

export const needsPaymentAnchorRefresh = (lesson: Lesson) =>
  Boolean(lesson.taxUpdatedAt && lesson.taxUpdatedAt > lesson.updatedAt);

export const defaultSinglePayment = (lesson: Lesson): SinglePaymentDraft => ({
  date: toDateKey(lesson.isPaid ? new Date() : (lesson.paymentDate ?? lesson.startTime)),
  amount: toReceivedAmountInput(lesson.isPaid ? lessonBalance(lesson).remaining : lesson.price),
});

export const createsStandaloneReceipt = (entry: LessonPaymentEntry, single: SinglePaymentDraft) =>
  entry.lesson.isPaid || single.taxOverride !== undefined;

export const refreshSelectedCandidates = (
  selected: PaymentCandidate[],
  page: PaymentCandidatesPage | null
) => {
  if (!page) return selected;
  const latest = new Map(page.lessons.map((lesson) => [lesson.id, lesson]));
  const updated = selected.map((lesson) => {
    const candidate = latest.get(lesson.id);
    return candidate && candidate.updatedAt > lesson.updatedAt ? candidate : lesson;
  });
  return updated.some((lesson, index) => lesson !== selected[index]) ? updated : selected;
};

export const candidateRemaining = (lesson: PaymentCandidate) =>
  lesson.remainingAmount ?? lesson.price;

export const refreshSinglePayment = (
  single: SinglePaymentDraft,
  previous: Lesson,
  updated: Lesson
) => {
  const before = defaultSinglePayment(previous);
  const after = defaultSinglePayment(updated);
  return {
    ...single,
    date: single.date === before.date ? after.date : single.date,
    amount: !single.amountEdited && single.amount === before.amount ? after.amount : single.amount,
  };
};

const defaultShareAmount = (lesson: PaymentLesson) =>
  String(lesson.remainingAmount ?? lesson.price);

const isDefaultShare = (allocation: PaymentAllocation) =>
  !allocation.amountEdited &&
  getPaymentKopecks(allocation.amount) === getPaymentKopecks(defaultShareAmount(allocation.lesson));

const sumDraftShares = (allocations: PaymentAllocation[]) =>
  allocations.reduce((sum, allocation) => sum + getPaymentKopecks(allocation.amount), 0);

const rebaseDraftShare = (
  lesson: PaymentLesson,
  previous?: PaymentAllocation
): PaymentAllocation => ({
  ...previous,
  lesson,
  amount: previous && !isDefaultShare(previous) ? previous.amount : defaultShareAmount(lesson),
});

const updateDraftShares = (
  current: PaymentDraft,
  allocations: PaymentAllocation[]
): PaymentDraft => {
  const sameLessons =
    current.allocations.length === allocations.length &&
    allocations.every(({ lesson }) =>
      current.allocations.some((previous) => previous.lesson.id === lesson.id)
    );
  const defaultTotal =
    !current.amountEdited &&
    sameLessons &&
    current.allocations.every(isDefaultShare) &&
    getPaymentKopecks(current.amount) === sumDraftShares(current.allocations);
  return {
    ...current,
    allocations,
    amount: defaultTotal ? String(sumDraftShares(allocations) / 100) : current.amount,
  };
};

export const preparePaymentDraft = (
  current: PaymentDraft,
  lessons: PaymentCandidate[],
  defaultDate: string,
  enteredAmount?: string,
  anchorTaxOverride?: boolean
): PaymentDraft => {
  const allocations = lessons.map((lesson, index) => {
    const previous = current.allocations.find(({ lesson: item }) => item.id === lesson.id);
    const share = rebaseDraftShare(toPaymentLesson(lesson), previous);
    return !previous && index === 0 && anchorTaxOverride !== undefined
      ? { ...share, taxOverride: anchorTaxOverride }
      : share;
  });
  if (current.allocations.length) return updateDraftShares(current, allocations);
  return {
    date: defaultDate,
    amount: enteredAmount ?? String(sumDraftShares(allocations) / 100),
    ...(enteredAmount !== undefined && { amountEdited: true }),
    allocations,
  };
};

export const refreshSelectedPaymentDraft = (
  {
    selected,
    anchor,
    draft,
    step,
  }: {
    selected: PaymentCandidate[];
    anchor: PaymentCandidate | null;
    draft: PaymentDraft;
    step: PaymentWizardStep;
  },
  page: PaymentCandidatesPage | null
) => {
  const updated = refreshSelectedCandidates(selected, page);
  if (updated === selected) return undefined;
  return {
    selected: updated,
    draft:
      step === "distribute"
        ? preparePaymentDraft(draft, anchor ? [anchor, ...updated] : updated, draft.date)
        : draft,
  };
};

export const describeSinglePaymentChange = (
  previous: SinglePaymentDraft,
  next: SinglePaymentDraft
) => {
  const amountChanged =
    next.amount !== previous.amount || Boolean(next.amountEdited && !previous.amountEdited);
  return {
    next: amountChanged || previous.amountEdited ? { ...next, amountEdited: true } : next,
    dateChanged: next.date !== previous.date,
    amountChanged,
    taxChanged: next.taxOverride !== previous.taxOverride,
  };
};

export const applySinglePaymentChange = (
  draft: PaymentDraft,
  { next, dateChanged, amountChanged, taxChanged }: ReturnType<typeof describeSinglePaymentChange>
): PaymentDraft => ({
  ...draft,
  date: dateChanged ? next.date : draft.date,
  amount: amountChanged ? next.amount : draft.amount,
  ...(amountChanged && { amountEdited: true }),
  allocations: taxChanged
    ? draft.allocations.map((allocation, index) =>
        index === 0 ? { ...allocation, taxOverride: next.taxOverride } : allocation
      )
    : draft.allocations,
});

const buildReceiptInput = (
  studentId: string | null,
  draft: Pick<PaymentDraft, "date" | "amount">,
  shares: ReceiptShareDraft[]
): Omit<CreatePaymentReceiptDto, "requestId"> => ({
  studentId,
  ...(shares.length === 1 && { standalone: true }),
  date: draft.date,
  amountKopecks: getPaymentKopecks(draft.amount),
  allocations: shares.map(({ lesson, amount, taxOverride }) => ({
    lessonId: lesson.id,
    expectedUpdatedAt: lesson.updatedAt,
    amountKopecks: getPaymentKopecks(amount),
    ...(taxOverride !== undefined && { isTaxExempt: taxOverride }),
  })),
});

const prepareReceiptAttempt = (
  input: Omit<CreatePaymentReceiptDto, "requestId">,
  previous: PaymentAttempt | null,
  requestId: string,
  entry: PaymentWizardEntry | null
) => {
  const attempt = resolvePaymentAttempt(input, previous, requestId);
  return {
    attempt,
    paymentReceipt: { ...input, requestId: attempt.requestId },
    editingLessonId:
      entry?.kind === "lesson" && (entry.deferReceipt || entry.onPaymentChange)
        ? entry.lesson.id
        : null,
  };
};

export const prepareSingleReceipt = (
  entry: LessonPaymentEntry,
  single: SinglePaymentDraft,
  previous: PaymentAttempt | null,
  requestId: string
) =>
  prepareReceiptAttempt(
    buildReceiptInput(entry.lesson.studentId, single, [{ ...single, lesson: entry.lesson }]),
    previous,
    requestId,
    entry
  );

export const prepareGroupedReceipt = (
  studentId: string | null,
  draft: PaymentDraft,
  lessons: PaymentCandidate[],
  previous: PaymentAttempt | null,
  requestId: string,
  entry: PaymentWizardEntry | null
) =>
  prepareReceiptAttempt(
    buildReceiptInput(
      studentId,
      draft,
      lessons.map((lesson, index) => ({ ...draft.allocations[index], lesson }))
    ),
    previous,
    requestId,
    entry
  );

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
  const { price, taxChoice } = entry.editorTerms ?? {};
  const projected = {
    ...lesson,
    ...(price !== undefined && { price }),
    ...(taxChoice !== undefined && {
      isTaxExempt:
        (taxChoice === "inherited" ? lesson.inheritedTaxMode : taxChoice) === "withoutTax",
    }),
  };
  const invalidated = Boolean(entry.invalidated || entry.lesson.studentId !== lesson.studentId);
  const canGroup =
    !invalidated && canRecordLessonReceipt(projected) && entry.groupStudentId === lesson.studentId;
  return {
    ...entry,
    lesson: projected,
    invalidated,
    groupStudentId: canGroup ? lesson.studentId : null,
    receiptAvailable: !invalidated && entry.receiptAvailable !== false,
  };
};

export const refreshDraftAnchor = (draft: PaymentDraft, lesson: Lesson): PaymentDraft =>
  updateDraftShares(
    draft,
    draft.allocations.map((allocation) =>
      allocation.lesson.id === lesson.id
        ? rebaseDraftShare(toPaymentLesson(toAnchorCandidate(lesson)), allocation)
        : allocation
    )
  );
