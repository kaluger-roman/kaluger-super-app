ALTER TABLE "lessons"
  ADD COLUMN "paymentRemainderExpected" BOOLEAN NOT NULL DEFAULT false,
  ALTER COLUMN "receivedAmount" TYPE DECIMAL(12,2);

ALTER TABLE "payment_allocations"
  ADD COLUMN "taxIndependent" BOOLEAN NOT NULL DEFAULT false;

-- Live allocations historically used the lesson's current tax mode.
UPDATE "payment_allocations" AS allocation
SET "isTaxExempt" = lesson."isTaxExempt"
FROM "lessons" AS lesson
WHERE allocation."lessonId" = lesson."id";

DROP INDEX "payment_allocations_lessonId_key";
CREATE UNIQUE INDEX "payment_allocations_receiptId_lessonId_key"
  ON "payment_allocations"("receiptId", "lessonId");
CREATE INDEX "payment_allocations_lessonId_idx" ON "payment_allocations"("lessonId");
