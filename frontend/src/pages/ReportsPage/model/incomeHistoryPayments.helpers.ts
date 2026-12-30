import { getPaymentKopecks } from "@features";
import type { PaymentDraft } from "@features";
import { SUBJECT_LABELS, formatTimeRange, pluralize, toDateKey } from "@shared";
import type { IncomeHistoryItem, MergePaymentReceiptDto } from "@shared";

import type {
  IncomeHistoryMergePreview,
  IncomeHistoryMergeSource,
} from "./incomeHistoryPayments.types";

export const formatPaymentsCount = (count: number): string =>
  pluralize(count, ["поступление", "поступления", "поступлений"]);

export const getIncomeHistoryItemKey = (entry: IncomeHistoryItem): string =>
  `${entry.kind}:${entry.id}`;

export const getIncomeHistoryItemName = (entry: IncomeHistoryItem): string =>
  entry.kind === "receipt" ? entry.studentName : (entry.student?.name ?? entry.prospectName ?? "");

const getPaymentLessonId = (entry: IncomeHistoryItem) =>
  entry.kind === "single" ? entry.lessonId : entry.allocations[0]?.lessonId;

export const getMergeSelectionHint = (
  entry: IncomeHistoryItem,
  selection: readonly IncomeHistoryMergeSource[] = []
) => {
  if (entry.kind === "receipt" && entry.refunds.length > 0) return "У оплаты есть возврат";
  if (!entry.studentId) return "Оплата без ученика";
  if (entry.kind === "receipt" && entry.allocations.length !== 1) {
    return "В поступлении несколько уроков";
  }
  const studentId = selection[0]?.entry.studentId;
  if (studentId && studentId !== entry.studentId) return "Другой ученик";
  const lessonId = getPaymentLessonId(entry);
  if (
    lessonId &&
    selection.some(
      ({ entry: selected }) =>
        getIncomeHistoryItemKey(selected) !== getIncomeHistoryItemKey(entry) &&
        getPaymentLessonId(selected) === lessonId
    )
  ) {
    return "За этот урок уже выбрано поступление";
  }
  return undefined;
};

export const toggleMergeSource = (
  selection: IncomeHistoryMergeSource[],
  source: IncomeHistoryMergeSource
): IncomeHistoryMergeSource[] => {
  const key = getIncomeHistoryItemKey(source.entry);
  if (selection.some(({ entry }) => getIncomeHistoryItemKey(entry) === key)) {
    return selection.filter(({ entry }) => getIncomeHistoryItemKey(entry) !== key);
  }
  return getMergeSelectionHint(source.entry, selection) ? selection : [...selection, source];
};

export const createMergeDraft = (sources: IncomeHistoryMergeSource[]): PaymentDraft => ({
  date: "",
  amount: String(
    sources.reduce((sum, { entry }) => sum + Math.round(entry.receivedAmount * 100), 0) / 100
  ),
  allocations: sources.map(({ entry }) => {
    const lesson = entry.kind === "single" ? entry : entry.allocations[0];
    const hasTaxMode = entry.kind === "receipt" || lesson.tax !== null;
    const isTaxExempt =
      entry.kind === "receipt" ? entry.allocations[0].isTaxExempt : lesson.tax?.kind === "EXEMPT";
    return {
      lesson: {
        id: getIncomeHistoryItemKey(entry),
        subject: SUBJECT_LABELS[lesson.subject],
        date: toDateKey(lesson.lessonStartTime),
        time: formatTimeRange(lesson.lessonStartTime, lesson.lessonEndTime),
        price: lesson.price,
        ...(hasTaxMode && { taxMode: isTaxExempt ? "withoutTax" : "withTax" }),
        status: !lesson.lessonId
          ? "Урок удалён"
          : lesson.lessonStatus === "COMPLETED"
            ? "Проведён"
            : "Запланирован",
      },
      amount: String(entry.receivedAmount),
    };
  }),
});

export const buildMergePaymentCommand = (
  sources: IncomeHistoryMergeSource[],
  { requestId, draft }: IncomeHistoryMergePreview
): MergePaymentReceiptDto => ({
  requestId,
  date: draft.date,
  amountKopecks: getPaymentKopecks(draft.amount),
  sources: sources.map(({ entry }, index) => ({
    kind: entry.kind,
    id: entry.id,
    revision: entry.revision,
    amountKopecks: getPaymentKopecks(draft.allocations[index].amount),
  })),
});
