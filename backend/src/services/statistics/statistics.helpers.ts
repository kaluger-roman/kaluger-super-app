import type { Prisma } from "@prisma/client";
import type { TaxRatePeriodDto } from "../../types";
import { allocationLesson, paymentBalances } from "../paymentLedger";
import type { PaymentReceiptRow } from "../paymentLedger";
import { effectiveAllocationTax } from "../paymentReceipts";
import { buildTaxBreakdown } from "../taxRate";
import type { DateRange, PaidLessonForTax, TaxSummary, TaxUser } from "./statistics.types";

export const decimalToNumber = (value: Prisma.Decimal | null | undefined) => value?.toNumber() ?? 0;

// Summed in whole kopecks: amounts are Decimal(10,2), float addition drifts.
const sumReceivedAmounts = (lessons: PaidLessonForTax[]): number =>
  lessons.reduce(
    (kopecks, lesson) => kopecks + Math.round(decimalToNumber(lesson.receivedAmount) * 100),
    0
  ) / 100;

export const toTaxPeriodDtos = (periods: TaxUser["taxRatePeriods"]): TaxRatePeriodDto[] =>
  periods.map((period) => ({
    id: period.id,
    startDate: period.startDate.toISOString(),
    rate: period.rate.toNumber(),
  }));

export const receiptTaxInputs = (receipt: PaymentReceiptRow): PaidLessonForTax[] =>
  paymentBalances(receipt).map(({ allocation, balance }) => {
    const lesson = allocationLesson(allocation);
    return {
      receivedAmount: allocation.amount,
      taxableBalance: balance,
      paymentDate: allocation.sourcePaymentDate ?? receipt.receivedAt,
      startTime: lesson.startTime,
      isTaxExempt: effectiveAllocationTax(allocation),
    };
  });

export const computeTaxSummary = (
  user: TaxUser | null,
  paidLessons: PaidLessonForTax[] | null,
  range: DateRange
): TaxSummary => {
  if (!user?.taxEnabled || !paidLessons) {
    return { taxAmount: null, taxBreakdown: null, taxExemptIncome: null };
  }

  const taxableLessons = paidLessons.filter((lesson) => !lesson.isTaxExempt);
  const exemptLessons = paidLessons.filter((lesson) => lesson.isTaxExempt);

  const periods = toTaxPeriodDtos(user.taxRatePeriods);
  // Pass the effective date (paymentDate ?? startTime) so legacy paid
  // lessons without a paymentDate still get a rate assigned.
  const lessonsForTax = taxableLessons.map((lesson) => ({
    price: (lesson.taxableBalance ?? lesson.receivedAmount)?.toNumber() ?? null,
    paymentDate: lesson.paymentDate ?? lesson.startTime,
  }));

  return {
    ...buildTaxBreakdown(lessonsForTax, periods, {
      start: range.gte,
      end: range.lte,
    }),
    taxExemptIncome: sumReceivedAmounts(exemptLessons),
  };
};
