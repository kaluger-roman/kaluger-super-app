import type { Lesson } from "@shared";

export type LessonPaymentChange = (
  lessonId: string,
  isPaid: boolean,
  paymentDate?: string,
  receivedAmount?: number
) => void;

export type LessonPaymentEntry = {
  kind: "lesson";
  lesson: Lesson;
  groupStudentId: string | null;
  onPaymentChange?: LessonPaymentChange;
};

export type PaymentWizardEntry = LessonPaymentEntry | { kind: "reports"; reference: string };
export type PaymentWizardStep = "single" | "student" | "pick" | "distribute";
