BEGIN;
LOCK TABLE "news_items" IN SHARE ROW EXCLUSIVE MODE;
DO $$
DECLARE duplicates TEXT;
BEGIN
  SELECT string_agg(version, ', ' ORDER BY version) INTO duplicates FROM (
    SELECT version FROM "news_items" WHERE version IS NOT NULL GROUP BY version HAVING count(*) > 1
  ) conflicts;
  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'Обнаружены повторяющиеся версии новостей: %', duplicates;
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "NewsDeliveryStatus" AS ENUM ('PENDING', 'RETRY', 'IN_FLIGHT', 'ACCEPTED', 'GONE', 'FAILED', 'UNKNOWN', 'NO_CHANNEL', 'CANCELLED');

-- DropIndex
DROP INDEX "news_items_publishedAt_idx";

-- AlterTable
ALTER TABLE "push_subscriptions" ADD COLUMN     "bindingVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "reminder_settings" ADD COLUMN     "newsConsentVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "newsNotificationsEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "news_items" ADD COLUMN     "pushSkipReason" TEXT,
ADD COLUMN     "summary" VARCHAR(220);

-- CreateTable
CREATE TABLE "news_images" (
    "newsId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "file" TEXT NOT NULL,
    "alt" TEXT NOT NULL,
    "caption" TEXT,
    "afterBlock" INTEGER,

    CONSTRAINT "news_images_pkey" PRIMARY KEY ("newsId","position")
);

-- CreateTable
CREATE TABLE "news_reads" (
    "userId" TEXT NOT NULL,
    "newsId" TEXT NOT NULL,

    CONSTRAINT "news_reads_pkey" PRIMARY KEY ("userId","newsId")
);

-- CreateTable
CREATE TABLE "news_campaigns" (
    "newsId" TEXT NOT NULL,
    "title" VARCHAR(60) NOT NULL,
    "body" VARCHAR(150) NOT NULL,
    "url" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "news_campaigns_pkey" PRIMARY KEY ("newsId")
);

-- CreateTable
CREATE TABLE "news_deliveries" (
    "newsId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bindingVersion" INTEGER NOT NULL,
    "newsConsentVersion" INTEGER NOT NULL,
    "status" "NewsDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "reason" TEXT,

    CONSTRAINT "news_deliveries_pkey" PRIMARY KEY ("newsId","subscriptionId")
);

-- CreateIndex
CREATE INDEX "news_images_file_idx" ON "news_images"("file");

-- CreateIndex
CREATE INDEX "news_reads_newsId_idx" ON "news_reads"("newsId");

-- CreateIndex
CREATE INDEX "news_deliveries_status_nextAttemptAt_idx" ON "news_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "news_items_version_key" ON "news_items"("version");

-- CreateIndex
CREATE INDEX "news_items_publishedAt_id_idx" ON "news_items"("publishedAt" DESC, "id" DESC);

-- AddForeignKey
ALTER TABLE "news_images" ADD CONSTRAINT "news_images_newsId_fkey" FOREIGN KEY ("newsId") REFERENCES "news_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_reads" ADD CONSTRAINT "news_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_reads" ADD CONSTRAINT "news_reads_newsId_fkey" FOREIGN KEY ("newsId") REFERENCES "news_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_campaigns" ADD CONSTRAINT "news_campaigns_newsId_fkey" FOREIGN KEY ("newsId") REFERENCES "news_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_deliveries" ADD CONSTRAINT "news_deliveries_newsId_fkey" FOREIGN KEY ("newsId") REFERENCES "news_campaigns"("newsId") ON DELETE CASCADE ON UPDATE CASCADE;


UPDATE "news_items" SET "pushSkipReason" = 'ARCHIVE';

INSERT INTO "reminder_settings" ("id", "userId", "updatedAt", "intervals", "newsNotificationsEnabled")
SELECT gen_random_uuid()::text, "userId", CURRENT_TIMESTAMP AT TIME ZONE 'UTC', ARRAY[]::integer[], true
FROM (
  SELECT DISTINCT "userId" FROM "push_subscriptions"
  WHERE "channel" = 'WEB_PUSH' AND "userId" IS NOT NULL AND "studentUserId" IS NULL
) subscribed
ON CONFLICT ("userId") DO UPDATE SET "newsNotificationsEnabled" = true;

ALTER TABLE "news_images" ADD CONSTRAINT "news_image_position" CHECK (
  ("position" = 0 AND "afterBlock" IS NULL) OR
  ("position" > 0 AND "caption" IS NOT NULL AND btrim("caption") <> '' AND ("afterBlock" IS NULL OR "afterBlock" >= 1))
);
ALTER TABLE "news_deliveries" ADD CONSTRAINT "news_attempt_limit" CHECK ("attempts" BETWEEN 0 AND 3);
COMMIT;
