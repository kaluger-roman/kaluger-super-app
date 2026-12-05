import type {
  IncomeHistoryAllocationDto,
  IncomeHistoryDayDto,
  IncomeHistoryEntryDto,
  IncomeHistoryReceiptDto,
  IncomeHistorySingleDto,
  IncomeHistorySummaryDto,
  IncomeHistoryTaxDto,
  TaxRatePeriodDto,
} from "../../types";
import { toDateKeyInTimezone } from "../../utils";
import type { StudentCommissionAllocation } from "../commission";
import { allocationLesson, sumMoney } from "../paymentLedger";
import type { PaymentReceiptRow } from "../paymentLedger";
import { makePaymentReceiptRevision } from "../paymentReceipts";
import type { TaxUser } from "../statistics";
import { toTaxPeriodDtos } from "../statistics";
import { resolveLessonTax } from "../taxRate";
import { INCOME_HISTORY_PAGE_SIZE } from "./incomeHistory.constants";
import type {
  IncomeHistoryContext,
  IncomeHistoryCursor,
  IncomeHistoryLessonRow,
  IncomeHistorySlice,
} from "./incomeHistory.types";

const compareCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const entryName = (entry: IncomeHistoryEntryDto) =>
  entry.kind === "receipt" ? entry.studentName : (entry.student?.name ?? entry.prospectName ?? "");

// Namesakes stay apart by student id; each trial or deleted learner's receipt is its own group.
const entryGroup = (entry: IncomeHistoryEntryDto) => entry.studentId ?? `no-student:${entry.id}`;

const entryLessonStart = (entry: IncomeHistoryEntryDto) =>
  entry.kind === "receipt" ? (entry.allocations[0]?.lessonStartTime ?? "") : entry.lessonStartTime;

export const compareEntriesWithinDay = (a: IncomeHistoryEntryDto, b: IncomeHistoryEntryDto) =>
  entryName(a).localeCompare(entryName(b), "ru", { sensitivity: "base" }) ||
  compareCodeUnits(entryGroup(a), entryGroup(b)) ||
  compareCodeUnits(entryLessonStart(a), entryLessonStart(b)) ||
  compareCodeUnits(a.id, b.id);

export const buildIncomeHistoryContext = (
  user: TaxUser | null,
  allocations: StudentCommissionAllocation[]
): IncomeHistoryContext => {
  const commissionCredits = allocations.length > 0 ? new Map<string, number>() : null;
  const deletedCommissionCredits = new Map<string, number>();

  for (const { allocation, deletedCredits } of allocations) {
    for (const [lessonId, credit] of allocation.creditByLessonId) {
      if (credit.state === "FACT") commissionCredits?.set(lessonId, credit.amount);
    }
    for (const credit of deletedCredits) {
      deletedCommissionCredits.set(credit.allocationId, credit.amount);
    }
  }

  return {
    taxPeriods: user?.taxEnabled ? toTaxPeriodDtos(user.taxRatePeriods) : null,
    commissionCredits,
    deletedCommissionCredits,
  };
};

// Tax uses the effective payment date and the same rounding per lesson as the Summary.
const resolveEntryTax = (
  isTaxExempt: boolean,
  receivedAmount: number,
  paidAt: Date,
  taxPeriods: TaxRatePeriodDto[] | null
): IncomeHistoryTaxDto | null => {
  if (!taxPeriods) return null;
  if (isTaxExempt) return { kind: "EXEMPT" };

  const { rate, isOutsidePeriods, tax } = resolveLessonTax(receivedAmount, paidAt, taxPeriods);
  return isOutsidePeriods ? { kind: "OUTSIDE_PERIODS" } : { kind: "TAXED", amount: tax, rate };
};

const lessonFields = (
  row: Pick<
    IncomeHistoryLessonRow,
    "subject" | "lessonType" | "startTime" | "endTime" | "status" | "price"
  >
) => ({
  subject: row.subject,
  lessonType: row.lessonType,
  lessonStartTime: row.startTime.toISOString(),
  lessonEndTime: row.endTime.toISOString(),
  lessonStatus: row.status,
  price: row.price?.toNumber() ?? 0,
});

export const toEntry = (
  row: IncomeHistoryLessonRow,
  { taxPeriods, commissionCredits }: IncomeHistoryContext
): IncomeHistorySingleDto => {
  const receivedAmount = row.receivedAmount?.toNumber() ?? 0;

  return {
    ...lessonFields(row),
    kind: "single",
    id: row.id,
    revision: row.updatedAt.toISOString(),
    lessonId: row.id,
    studentId: row.studentId,
    student: row.student,
    prospectName: row.prospectName,
    receivedAmount,
    hasPaymentDate: row.paymentDate !== null,
    paymentDate: row.paymentDate?.toISOString() ?? null,
    tax: resolveEntryTax(
      row.isTaxExempt,
      receivedAmount,
      row.paymentDate ?? row.startTime,
      taxPeriods
    ),
    commissionCredit: commissionCredits?.get(row.id) ?? null,
  };
};

export const toReceiptEntry = (
  receipt: PaymentReceiptRow,
  timezone: string,
  context: IncomeHistoryContext
): IncomeHistoryReceiptDto => {
  const allocations = receipt.allocations.map((allocation): IncomeHistoryAllocationDto => {
    const lesson = allocationLesson(allocation);
    const receivedAmount = allocation.amount.toNumber();
    const commissionCredit = allocation.lessonId
      ? context.commissionCredits?.get(allocation.lessonId)
      : context.deletedCommissionCredits.get(allocation.id);

    return {
      ...lessonFields(lesson),
      allocationId: allocation.id,
      lessonId: allocation.lessonId,
      receivedAmount,
      hasPaymentDate: allocation.hasPaymentDate,
      tax: resolveEntryTax(
        lesson.isTaxExempt,
        receivedAmount,
        allocation.sourcePaymentDate ?? receipt.receivedAt,
        context.taxPeriods
      ),
      commissionCredit: commissionCredit ?? null,
    };
  });

  allocations.sort(
    (a, b) =>
      compareCodeUnits(a.lessonStartTime, b.lessonStartTime) ||
      compareCodeUnits(a.allocationId, b.allocationId)
  );

  return {
    kind: "receipt",
    id: receipt.id,
    revision: makePaymentReceiptRevision(receipt),
    studentId: receipt.studentId,
    student: receipt.student,
    studentName: receipt.student?.name ?? receipt.prospectName ?? "Ученик удалён",
    date: toDateKeyInTimezone(receipt.receivedAt, timezone),
    receivedAmount: receipt.amount.toNumber(),
    allocations,
  };
};

const paymentDetails = (
  entry: IncomeHistoryEntryDto
): Array<IncomeHistorySingleDto | IncomeHistoryAllocationDto> =>
  entry.kind === "receipt" ? entry.allocations : [entry];

const getTaxAmount = ({ tax }: IncomeHistorySingleDto | IncomeHistoryAllocationDto) =>
  tax?.kind === "TAXED" ? tax.amount : 0;

export const groupIntoDays = (
  rows: IncomeHistoryLessonRow[],
  timezone: string,
  context: IncomeHistoryContext,
  receipts: PaymentReceiptRow[] = []
): IncomeHistoryDayDto[] => {
  const byDay = new Map<string, IncomeHistoryEntryDto[]>();

  const addEntry = (date: string, entry: IncomeHistoryEntryDto) => {
    const entries = byDay.get(date);
    if (entries) entries.push(entry);
    else byDay.set(date, [entry]);
  };

  for (const row of rows) {
    const day = toDateKeyInTimezone(row.paymentDate ?? row.startTime, timezone);
    addEntry(day, toEntry(row, context));
  }
  for (const receipt of receipts) {
    const entry = toReceiptEntry(receipt, timezone, context);
    addEntry(entry.date, entry);
  }

  return [...byDay.entries()]
    .sort(([a], [b]) => compareCodeUnits(b, a))
    .map(([date, entries]) => ({
      date,
      total: sumMoney(entries.map((entry) => entry.receivedAmount)),
      taxTotal: context.taxPeriods
        ? sumMoney(entries.flatMap(paymentDetails).map(getTaxAmount))
        : null,
      entries: entries.sort(compareEntriesWithinDay),
    }));
};

export const buildSummary = (
  days: IncomeHistoryDayDto[],
  { taxPeriods, commissionCredits }: IncomeHistoryContext
): IncomeHistorySummaryDto => {
  const entries = days.flatMap((day) => day.entries);
  const details = entries.flatMap(paymentDetails);
  const exemptAmounts = details
    .filter((entry) => entry.tax?.kind === "EXEMPT")
    .map((entry) => entry.receivedAmount);

  return {
    total: sumMoney(days.map((day) => day.total)),
    count: entries.length,
    taxTotal: taxPeriods ? sumMoney(details.map(getTaxAmount)) : null,
    taxExemptTotal: taxPeriods ? sumMoney(exemptAmounts) : null,
    commissionTotal: commissionCredits
      ? sumMoney(details.map((entry) => entry.commissionCredit ?? 0))
      : null,
  };
};

const countEntries = (days: IncomeHistoryDayDto[]) =>
  days.reduce((count, day) => count + day.entries.length, 0);

const takeWholeDays = (days: IncomeHistoryDayDto[], pageSize: number) => {
  const taken: IncomeHistoryDayDto[] = [];
  let count = 0;
  for (const day of days) {
    if (taken.length > 0 && count + day.entries.length > pageSize) break;
    taken.push(day);
    count += day.entries.length;
  }
  return taken;
};

// Days are newest first and never split. `before` continues strictly after
// the given day; `through` reloads every day down to the given one inclusive,
// ignoring the page size, so a reload keeps the depth the tutor scrolled to.
export const slicePage = (
  days: IncomeHistoryDayDto[],
  { before, through }: IncomeHistoryCursor,
  pageSize: number = INCOME_HISTORY_PAGE_SIZE
): IncomeHistorySlice => {
  const candidates = before ? days.filter((day) => day.date < before) : days;
  const taken = through
    ? candidates.filter((day) => day.date >= through)
    : takeWholeDays(candidates, pageSize);
  const rest = candidates.slice(taken.length);
  const lastTaken = taken.length > 0 ? taken[taken.length - 1].date : (through ?? null);

  return {
    days: taken,
    page: {
      nextCursor: rest.length > 0 ? lastTaken : null,
      remainingCount: countEntries(rest),
    },
  };
};
