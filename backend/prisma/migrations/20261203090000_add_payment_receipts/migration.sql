-- CreateTable
CREATE TABLE "public"."payment_receipts" (
    "id" TEXT NOT NULL,
    "tutorId" TEXT NOT NULL,
    "studentId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."payment_allocations" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "lessonId" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "subject" "public"."Subject" NOT NULL,
    "lessonType" "public"."LessonType" NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "status" "public"."LessonStatus" NOT NULL,
    "price" DECIMAL(10,2),
    "isTaxExempt" BOOLEAN NOT NULL,
    "deletedCommissionCredit" DECIMAL(10,2),

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."payment_operations" (
    "tutorId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "receiptIds" TEXT[],
    "affectedLessonIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_operations_pkey" PRIMARY KEY ("tutorId","operationId")
);

-- CreateIndex
CREATE INDEX "payment_receipts_tutorId_receivedAt_idx" ON "public"."payment_receipts"("tutorId", "receivedAt");

-- CreateIndex
CREATE INDEX "payment_receipts_studentId_idx" ON "public"."payment_receipts"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_lessonId_key" ON "public"."payment_allocations"("lessonId");

-- CreateIndex
CREATE INDEX "payment_allocations_receiptId_idx" ON "public"."payment_allocations"("receiptId");

-- AddForeignKey
ALTER TABLE "public"."payment_receipts" ADD CONSTRAINT "payment_receipts_tutorId_fkey" FOREIGN KEY ("tutorId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."payment_receipts" ADD CONSTRAINT "payment_receipts_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "public"."students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."payment_allocations" ADD CONSTRAINT "payment_allocations_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "public"."payment_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."payment_allocations" ADD CONSTRAINT "payment_allocations_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "public"."lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."payment_operations" ADD CONSTRAINT "payment_operations_tutorId_fkey" FOREIGN KEY ("tutorId") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
