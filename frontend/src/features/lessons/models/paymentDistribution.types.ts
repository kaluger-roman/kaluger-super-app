import type { LessonTaxMode } from "@shared";

export type PaymentLesson = {
  id: string;
  subject: string;
  date: string;
  time: string;
  price: number;
  remainingAmount?: number;
  status: string;
  taxMode?: LessonTaxMode;
};

export type PaymentAllocation = {
  lesson: PaymentLesson;
  amount: string;
  amountEdited?: boolean;
  taxOverride?: boolean;
};

export type PaymentDraft = {
  date: string;
  amount: string;
  amountEdited?: boolean;
  allocations: PaymentAllocation[];
};
