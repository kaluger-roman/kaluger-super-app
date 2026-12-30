import type { Lesson, Prisma } from "@prisma/client";
import { lessonPaymentSnapshot } from "./paymentReceipts.helpers";

export const movePaymentAllocations = async (
  tx: Prisma.TransactionClient,
  lessonId: string,
  recipient: Lesson
) => {
  const { isTaxExempt, ...snapshot } = lessonPaymentSnapshot(recipient);
  await tx.paymentAllocation.updateMany({
    where: { lessonId, taxIndependent: false },
    data: { lessonId: recipient.id, isTaxExempt, ...snapshot },
  });
  await tx.paymentAllocation.updateMany({
    where: { lessonId, taxIndependent: true },
    data: { lessonId: recipient.id, ...snapshot },
  });
};
