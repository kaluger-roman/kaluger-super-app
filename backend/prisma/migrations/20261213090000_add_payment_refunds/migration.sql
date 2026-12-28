-- AlterTable
ALTER TABLE "public"."payment_receipts" ADD COLUMN     "isStandalone" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "refundRevision" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "public"."payment_refunds" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),

    CONSTRAINT "payment_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."payment_refund_allocations" (
    "refundId" TEXT NOT NULL,
    "allocationId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "payment_refund_allocations_pkey" PRIMARY KEY ("refundId","allocationId")
);

-- CreateIndex
CREATE INDEX "payment_refunds_receiptId_voidedAt_idx" ON "public"."payment_refunds"("receiptId", "voidedAt");

-- CreateIndex
CREATE INDEX "payment_refunds_refundedAt_voidedAt_idx" ON "public"."payment_refunds"("refundedAt", "voidedAt");

-- CreateIndex
CREATE INDEX "payment_refund_allocations_allocationId_idx" ON "public"."payment_refund_allocations"("allocationId");

-- AddForeignKey
ALTER TABLE "public"."payment_refunds" ADD CONSTRAINT "payment_refunds_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "public"."payment_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."payment_refund_allocations" ADD CONSTRAINT "payment_refund_allocations_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "public"."payment_refunds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."payment_refund_allocations" ADD CONSTRAINT "payment_refund_allocations_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "public"."payment_allocations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."payment_refunds"
  ADD CONSTRAINT "payment_refunds_positive_amount" CHECK ("amount" > 0);

ALTER TABLE "public"."payment_refund_allocations"
  ADD CONSTRAINT "payment_refund_allocations_positive_amount" CHECK ("amount" > 0);
