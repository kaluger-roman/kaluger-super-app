ALTER TABLE "public"."payment_receipts"
  ADD CONSTRAINT "payment_receipts_positive_amount" CHECK ("amount" > 0);

ALTER TABLE "public"."payment_allocations"
  ADD CONSTRAINT "payment_allocations_positive_amount" CHECK ("amount" > 0),
  ADD CONSTRAINT "payment_allocations_valid_credit" CHECK ("deletedCommissionCredit" BETWEEN 0 AND "amount");

ALTER TABLE "public"."payment_operations"
  ALTER COLUMN "receiptIds" SET NOT NULL,
  ALTER COLUMN "affectedLessonIds" SET NOT NULL;
