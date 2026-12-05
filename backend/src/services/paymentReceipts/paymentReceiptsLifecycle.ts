import type { Lesson, Prisma } from "@prisma/client";
import { lessonPaymentSnapshot } from "./paymentReceipts.helpers";

export const movePaymentAllocation = (
  tx: Prisma.TransactionClient,
  lessonId: string,
  recipient: Lesson
) =>
  tx.paymentAllocation.update({
    where: { lessonId },
    data: { lessonId: recipient.id, ...lessonPaymentSnapshot(recipient) },
  });
