import type { Lesson, PaymentReceipt, PaymentReceiptAllocation } from "@shared";

export const paidLesson: Lesson = {
  id: "a",
  subject: "MATHEMATICS",
  lessonType: "EGE",
  status: "SCHEDULED",
  isPaid: true,
  receivedAmount: 1000,
  refundedAmount: 0,
  price: 1000,
  studentId: "student",
  student: { id: "student", name: "Аня", archived: false },
  startTime: "2025-11-25T10:00:00",
  endTime: "2025-11-25T11:00:00",
  createdAt: "2025-11-01T10:00:00.000Z",
  updatedAt: "2025-11-25T11:00:00.000Z",
};

const part: PaymentReceiptAllocation = {
  allocationId: "one",
  lessonId: paidLesson.id,
  subject: paidLesson.subject,
  lessonType: paidLesson.lessonType,
  lessonStartTime: paidLesson.startTime,
  lessonEndTime: paidLesson.endTime,
  lessonStatus: paidLesson.status,
  hasPaymentDate: true,
  price: 1200,
  receivedAmount: 1200,
  refundedAmount: 0,
  isTaxExempt: false,
  taxIndependent: false,
  tax: null,
  commissionCredit: null,
};

export const groupPayment: PaymentReceipt = {
  kind: "receipt",
  id: "group",
  revision: "v1",
  studentName: "Аня",
  studentId: "student",
  student: { name: "Аня", archived: false },
  date: "2025-11-24",
  receivedAmount: 2000,
  allocations: [
    part,
    {
      ...part,
      allocationId: "two",
      lessonId: "b",
      lessonStartTime: "2025-11-26T10:00:00",
      price: 800,
      receivedAmount: 800,
    },
  ],
  isStandalone: false,
  refunds: [],
};

export const partialPayment: PaymentReceipt = {
  ...groupPayment,
  revision: "v2",
  allocations: [{ ...part, refundedAmount: 300 }, groupPayment.allocations[1]],
  refunds: [
    {
      id: "refund",
      date: "2025-12-05",
      amount: 300,
      allocations: [{ allocationId: "one", amount: 300 }],
    },
  ],
};
