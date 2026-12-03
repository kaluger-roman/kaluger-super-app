import { formatDateLong, formatWeekRange } from "@shared";

import type { ReportsPeriod } from "../../model";

// formatWeekRange prints the year only once, at the end of the range.
export const formatAppliedPeriod = (range: ReportsPeriod | null): string => {
  if (!range) return "";
  const isSameYear =
    new Date(range.startDate).getFullYear() === new Date(range.endDate).getFullYear();
  return isSameYear
    ? formatWeekRange(range.startDate, range.endDate)
    : `${formatDateLong(range.startDate)} — ${formatDateLong(range.endDate)}`;
};
