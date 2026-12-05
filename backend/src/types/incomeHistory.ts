import type { LessonStatus, LessonType, Subject } from "@prisma/client";

export type IncomeHistoryTaxDto =
  | { kind: "TAXED"; amount: number; rate: number }
  | { kind: "OUTSIDE_PERIODS" }
  | { kind: "EXEMPT" };

type IncomeLessonFieldsDto = {
  subject: Subject;
  lessonType: LessonType;
  lessonStartTime: string;
  lessonEndTime: string;
  lessonStatus: LessonStatus;
  price: number;
  receivedAmount: number;
  tax: IncomeHistoryTaxDto | null;
  commissionCredit: number | null;
};

type IncomeStudentDto = { name: string; archived: boolean } | null;

export type IncomeHistorySingleDto = IncomeLessonFieldsDto & {
  kind: "single";
  id: string;
  revision: string;
  lessonId: string;
  studentId: string | null;
  student: IncomeStudentDto;
  prospectName: string | null;
  hasPaymentDate: boolean;
  paymentDate: string | null;
};

export type IncomeHistoryAllocationDto = IncomeLessonFieldsDto & {
  allocationId: string;
  lessonId: string | null;
  hasPaymentDate: boolean;
};

export type IncomeHistoryReceiptDto = {
  kind: "receipt";
  id: string;
  revision: string;
  studentId: string | null;
  student: IncomeStudentDto;
  studentName: string;
  date: string;
  receivedAmount: number;
  allocations: IncomeHistoryAllocationDto[];
};

export type IncomeHistoryEntryDto = IncomeHistorySingleDto | IncomeHistoryReceiptDto;

export type IncomeHistoryDayDto = {
  date: string;
  total: number;
  taxTotal: number | null;
  entries: IncomeHistoryEntryDto[];
};

export type IncomeHistorySummaryDto = {
  total: number;
  count: number;
  taxTotal: number | null;
  taxExemptTotal: number | null;
  commissionTotal: number | null;
};

export type IncomeHistoryPageDto = {
  nextCursor: string | null;
  remainingCount: number;
};

export type IncomeHistoryDto = {
  summary: IncomeHistorySummaryDto;
  days: IncomeHistoryDayDto[];
  page: IncomeHistoryPageDto;
};

export type IncomeHistoryQuery = {
  startDate?: string;
  endDate?: string;
  before?: string;
  through?: string;
};
