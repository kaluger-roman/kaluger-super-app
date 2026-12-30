import { toDateKey } from "@shared";
import type {
  ConfirmStudentTaxRuleDto,
  LessonTaxMode,
  Student,
  StudentTaxRulePreview,
  TaxRuleLesson,
} from "@shared";

import type {
  TaxRuleDraft,
  TaxRuleDraftChange,
  TaxRuleRequestContext,
} from "./studentTaxRule.types";

const PAGE_SIZE = 10;

export const createTaxRuleDraft = (
  generation: number,
  student: Student,
  newRule: LessonTaxMode
): TaxRuleDraft => ({
  generation,
  studentId: student.id,
  studentName: student.name,
  newRule,
  currentRule: student.taxRule ?? "unset",
  ruleRevision: student.taxRuleRevision,
  preview: null,
  applyToExisting: false,
  includePaid: false,
  resetExceptions: false,
  selectedIds: new Set<string>(),
  period: "past",
  month: "",
  shown: PAGE_SIZE,
  phase: "idle",
  needsPreview: student.taxRuleRevision === undefined,
  error: null,
  previewError: null,
});

export const matchesTaxRuleRequest = (
  draft: TaxRuleDraft | null,
  { studentId, generation }: TaxRuleRequestContext
): draft is TaxRuleDraft => draft?.studentId === studentId && draft.generation === generation;

const canSelect = (
  lesson: TaxRuleLesson,
  { includePaid, resetExceptions }: Pick<TaxRuleDraft, "includePaid" | "resetExceptions">
) =>
  (includePaid || lesson.payment.kind === "unpaid") &&
  (resetExceptions || lesson.tax.source !== "manual");

export const taxRuleRows = (draft: TaxRuleDraft) => {
  if (!draft.preview) return [];
  const boundary = Date.parse(draft.preview.asOf);
  const items = draft.preview.lessons.filter((lesson) => {
    if (draft.period === "month") return toDateKey(lesson.startTime).slice(0, 7) === draft.month;
    const past = Date.parse(lesson.startTime) <= boundary;
    return draft.period === "past" ? past : !past;
  });
  if (draft.period === "past") items.reverse();
  return items.map((lesson) => ({ ...lesson, canSelect: canSelect(lesson, draft) }));
};

const retainSelectable = (draft: TaxRuleDraft) =>
  new Set(
    draft.preview?.lessons
      .filter((lesson) => draft.selectedIds.has(lesson.id) && canSelect(lesson, draft))
      .map(({ id }) => id)
  );

export const changeTaxRuleDraft = (
  draft: TaxRuleDraft,
  change: TaxRuleDraftChange
): TaxRuleDraft => {
  switch (change.kind) {
    case "apply":
      return change.checked
        ? { ...draft, applyToExisting: true }
        : {
            ...draft,
            applyToExisting: false,
            includePaid: false,
            resetExceptions: false,
            selectedIds: new Set(),
          };
    case "period":
      return { ...draft, period: change.period, shown: PAGE_SIZE };
    case "month":
      return { ...draft, month: change.month, shown: PAGE_SIZE };
    case "more":
      return { ...draft, shown: draft.shown + PAGE_SIZE };
    case "includePaid":
    case "resetExceptions": {
      const updated = { ...draft, [change.kind]: change.checked };
      return { ...updated, selectedIds: retainSelectable(updated) };
    }
    default: {
      if (!draft.applyToExisting || draft.needsPreview) return draft;
      const selection = new Set(draft.selectedIds);
      for (const lesson of taxRuleRows(draft)) {
        if (!lesson.canSelect || (change.kind === "select" && lesson.id !== change.id)) continue;
        if (change.checked) selection.add(lesson.id);
        else selection.delete(lesson.id);
      }
      return { ...draft, selectedIds: selection };
    }
  }
};

export const applyTaxRulePreview = (
  draft: TaxRuleDraft,
  preview: StudentTaxRulePreview
): TaxRuleDraft => {
  const { taxRule, taxRuleRevision, asOf } = preview;
  const error =
    taxRule === draft.newRule
      ? "Этот налоговый режим уже сохранён. Выберите другой режим в карточке ученика."
      : draft.ruleRevision !== undefined && draft.ruleRevision !== taxRuleRevision
        ? "Налоговый режим ученика изменился. Проверьте правило и подтвердите выбор."
        : draft.error;
  const updated: TaxRuleDraft = {
    ...draft,
    preview,
    error,
    previewError: null,
    currentRule: taxRule,
    ruleRevision: taxRuleRevision,
    month: draft.month || toDateKey(asOf).slice(0, 7),
    phase: "idle",
    needsPreview: false,
  };
  return { ...updated, selectedIds: retainSelectable(updated) };
};

const selectedLessons = (draft: TaxRuleDraft) =>
  draft.applyToExisting
    ? (draft.preview?.lessons.filter(({ id }) => draft.selectedIds.has(id)) ?? [])
    : [];

export const taxRuleCounts = (draft: TaxRuleDraft) => {
  const lessons = selectedLessons(draft);
  const affected = new Set<string>();
  let changedCount = 0;
  for (const { id, tax, payment } of lessons) {
    const changedMode = tax.mode !== draft.newRule;
    if (changedMode || tax.source !== "automatic") changedCount += 1;
    if (!changedMode || payment.kind === "unpaid") continue;
    if (payment.kind === "single") {
      if ((payment.receivedAmount ?? 0) > 0) affected.add(`single:${id}`);
      continue;
    }
    const receipts = payment.kind === "receipts" ? payment.receipts : [payment];
    for (const receipt of receipts) {
      if (!receipt.taxIndependent && receipt.receivedAmount > 0) {
        affected.add(`receipt:${receipt.receiptId}`);
      }
    }
  }

  return { selectedCount: lessons.length, changedCount, affectedReceipts: affected.size };
};

export const canConfirmTaxRule = (
  draft: TaxRuleDraft
): draft is TaxRuleDraft & { ruleRevision: number } =>
  draft.phase === "idle" &&
  !draft.needsPreview &&
  draft.ruleRevision !== undefined &&
  draft.currentRule !== draft.newRule &&
  (!draft.applyToExisting || draft.preview !== null);

export const buildTaxRuleConfirmation = (
  draft: TaxRuleDraft & { ruleRevision: number }
): ConfirmStudentTaxRuleDto => {
  const { changedCount, affectedReceipts } = taxRuleCounts(draft);
  return {
    taxRule: draft.newRule,
    expectedRuleRevision: draft.ruleRevision,
    includePaid: draft.applyToExisting && draft.includePaid,
    resetExceptions: draft.applyToExisting && draft.resetExceptions,
    lessons: selectedLessons(draft).map(({ id, revision }) => ({ id, revision })),
    expectedChangedLessonCount: changedCount,
    expectedAffectedPaymentCount: affectedReceipts,
  };
};
