-- The original weekly slot of an already moved lesson was not recorded.
UPDATE "lessons"
SET "legacySeriesTaxExempt" = NULL
WHERE "isRecurring"
  AND "status" = 'RESCHEDULED'
  AND "recurringOriginalStartTime" IS NULL
  AND "legacySeriesTaxExempt" IS NOT NULL;
