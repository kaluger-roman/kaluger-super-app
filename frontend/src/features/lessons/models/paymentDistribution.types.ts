import type { LessonTaxMode } from "@shared";

export type PaymentLesson = {
  id: string;
  subject: string;
  date: string;
  time: string;
  price: number;
  status: string;
  taxMode?: LessonTaxMode;
};

export type PaymentAllocation = {
  lesson: PaymentLesson;
  amount: string;
};

export type PaymentDraft = {
  date: string;
  amount: string;
  allocations: PaymentAllocation[];
};
