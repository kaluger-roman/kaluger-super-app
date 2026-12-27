export type LessonForTax = { price: number | null; paymentDate: Date | null };

export type FilterRange = { start: Date; end: Date };

export type RateInRange = { rate: number; isOutsidePeriods: boolean };

export type LessonTax = RateInRange & { tax: number };
