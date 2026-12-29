import type { TaxBreakdownEntry, TaxRatePeriodDto } from "../../types";

export const sortPeriodsByStartAsc = (periods: TaxRatePeriodDto[]): TaxRatePeriodDto[] =>
  [...periods].sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

export const bucketKey = (rate: number, isOutside: boolean): string =>
  `${rate}|${isOutside ? "out" : "in"}`;

export const compareBucketEntries = (a: TaxBreakdownEntry, b: TaxBreakdownEntry): number => {
  if (a.rate !== b.rate) return a.rate - b.rate;
  // outside-of-periods entry comes before in-period entry of the same rate
  return Number(b.isOutsidePeriods ?? false) - Number(a.isOutsidePeriods ?? false);
};
