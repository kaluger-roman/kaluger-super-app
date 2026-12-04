BEGIN;

ALTER TABLE "lessons"
  ADD COLUMN "recurringOriginalDetails" JSONB,
  ADD COLUMN "recurringOriginalUnknown" BOOLEAN NOT NULL DEFAULT false;

UPDATE "lessons"
SET "recurringOriginalUnknown" = true, "legacySeriesTaxExempt" = NULL
WHERE "isRecurring"
  AND "status" = 'RESCHEDULED'
  AND "recurringOriginalStartTime" IS NULL;

COMMIT;
