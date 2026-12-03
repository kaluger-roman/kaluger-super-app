export type PaymentLesson = {
  id: string;
  subject: string;
  date: string;
  time: string;
  price: number;
  status: string;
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
