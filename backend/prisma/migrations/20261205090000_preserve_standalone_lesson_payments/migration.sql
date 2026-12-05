ALTER TABLE "payment_receipts" ADD COLUMN "prospectName" TEXT;
ALTER TABLE "payment_allocations" ADD COLUMN "hasPaymentDate" BOOLEAN NOT NULL DEFAULT true;
