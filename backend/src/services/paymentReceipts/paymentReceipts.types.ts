import type { Prisma } from "@prisma/client";
import type { RECEIPT_INCLUDE } from "./paymentReceipts.constants";

export type ReceiptForMutation = Prisma.PaymentReceiptGetPayload<{
  include: typeof RECEIPT_INCLUDE;
}>;

export type PaymentCandidateQuery = {
  studentId: string;
  reference: Date;
  mode: "before" | "after" | "month";
  timezone: string;
  month?: string;
  cursor?: { startTime: Date; id: string };
  anchorLessonId?: string;
};

export type PaymentOperationIdentity = {
  tutorId: string;
  operationId: string;
  requestHash: string;
};
