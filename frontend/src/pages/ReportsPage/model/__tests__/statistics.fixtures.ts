import type { Statistics } from "@shared";

export const makeStatistics = (overrides: Partial<Statistics> = {}): Statistics => ({
  completedLessons: 0,
  cancelledLessons: 0,
  upcomingLessons: 0,
  totalLessons: 0,
  earnings: 0,
  lastMonthEarnings: 0,
  lostEarnings: 0,
  averageLessonPrice: 0,
  paymentsInRangeSum: 0,
  paymentsInRangeCount: 0,
  refundsInRangeSum: 0,
  refundsInRangeCount: 0,
  netPaymentsInRangeSum: 0,
  taxAmount: null,
  taxExemptIncome: null,
  taxBreakdown: null,
  ...overrides,
});
