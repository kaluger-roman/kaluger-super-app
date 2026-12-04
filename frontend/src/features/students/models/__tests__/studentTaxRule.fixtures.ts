import type { Student, StudentTaxRulePreview, TaxRuleLesson } from "@shared";

export const student: Student = {
  id: "student-1",
  name: "Александра Котова",
  archived: false,
  taxRule: "withTax",
  taxRuleRevision: 0,
  createdAt: "2026-01-01T10:00:00Z",
  updatedAt: "2026-01-01T10:00:00Z",
};

export const lesson = (day: number, overrides: Partial<TaxRuleLesson> = {}): TaxRuleLesson => {
  const date = `2026-11-${String(day).padStart(2, "0")}`;
  return {
    id: `lesson-${day}`,
    revision: `revision-${day}`,
    subject: "MATHEMATICS",
    lessonType: "OGE",
    startTime: `${date}T12:00:00Z`,
    endTime: `${date}T13:00:00Z`,
    status: "SCHEDULED",
    tax: { mode: "withTax", source: "automatic" },
    payment: { kind: "unpaid" },
    ...overrides,
  };
};

export const preview: StudentTaxRulePreview = {
  studentId: student.id,
  taxRule: "withTax",
  taxRuleRevision: 0,
  asOf: "2026-11-18T12:00:00Z",
  lessons: [
    ...Array.from({ length: 15 }, (_, index) =>
      lesson(index + 1, index === 0 ? { tax: { mode: "withTax", source: "legacy" } } : {})
    ),
    lesson(16, {
      payment: {
        kind: "receipt",
        receiptId: "receipt-1",
        receivedAmount: 1000,
        paymentDate: "2026-11-11T12:00:00Z",
      },
    }),
    lesson(17, {
      tax: { mode: "withoutTax", source: "manual" },
      payment: { kind: "single", paymentDate: null, receivedAmount: 0 },
    }),
    lesson(19),
    lesson(20, {
      payment: {
        kind: "receipt",
        receiptId: "receipt-1",
        receivedAmount: 1500,
        paymentDate: "2026-11-11T12:00:00Z",
      },
    }),
  ],
};

export const confirmed = {
  studentId: student.id,
  taxRule: "withoutTax" as const,
  taxRuleRevision: 1,
  changedLessonIds: [],
  changedLessonsUpdatedAt: null,
  affectedPaymentCount: 0,
};
