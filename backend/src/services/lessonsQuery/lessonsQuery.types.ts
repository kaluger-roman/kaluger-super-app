export type LessonsQueryParams = {
  startDate?: string;
  endDate?: string;
  studentId?: string;
  status?: string;
  upcoming?: string;
  currentTime?: string;
  page?: string;
  limit?: string;
  weekly?: string;
  noPagination?: string;
  weekStart?: string;
  onlyUnpaid?: string;
  onlyWithoutHomework?: string;
  paymentDateFrom?: string;
  paymentDateTo?: string;
};

export type LessonsPagination = {
  page: number;
  limit: number;
  skip: number;
};

export type PaymentDateRange = { gte?: Date; lte?: Date };

export type LessonsPageOptions = {
  tutorId: string;
  orderAsc: boolean;
  pagination: LessonsPagination | null;
  onlyUnpaid: boolean;
  paymentDateRange?: PaymentDateRange;
};

export type PaymentsSummary = {
  sum: number;
  count: number;
};
