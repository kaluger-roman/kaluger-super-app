import { createHash } from "node:crypto";

type Money = { toString: () => string };

type ReceiptRevisionInput = {
  id: string;
  studentId: string | null;
  receivedAt: Date;
  amount: Money;
  refundRevision: number;
  updatedAt: Date;
  allocations: readonly {
    id: string;
    lessonId: string | null;
    amount: Money;
    sourcePaymentDate?: Date | null;
    lesson: { updatedAt: Date } | null;
  }[];
};

// Live lesson revisions also cover changes by cron and recurring-series updates.
export const makePaymentReceiptRevision = ({
  id,
  studentId,
  receivedAt,
  amount,
  refundRevision,
  updatedAt,
  allocations,
}: ReceiptRevisionInput): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        id,
        studentId,
        receivedAt,
        amount.toString(),
        refundRevision,
        updatedAt,
        allocations
          .map(({ id: allocationId, lessonId, amount: share, sourcePaymentDate, lesson }) => [
            allocationId,
            lessonId,
            share.toString(),
            sourcePaymentDate ?? null,
            lesson?.updatedAt,
          ])
          .sort(([a], [b]) => String(a).localeCompare(String(b))),
      ])
    )
    .digest("hex");
