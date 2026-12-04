BEGIN;

-- Receipt edits can move a payment between these tables while it is being classified.
LOCK TABLE "students", "lessons", "payment_receipts", "payment_allocations" IN SHARE ROW EXCLUSIVE MODE;

CREATE TYPE "StudentTaxRuleMode" AS ENUM ('WITH_TAX', 'WITHOUT_TAX');
CREATE TYPE "LessonTaxSource" AS ENUM ('AUTOMATIC', 'MANUAL', 'LEGACY');

ALTER TABLE "students"
  ADD COLUMN "taxRule" "StudentTaxRuleMode",
  ADD COLUMN "taxRuleRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "students" ALTER COLUMN "taxRule" SET DEFAULT 'WITH_TAX';

ALTER TABLE "lessons"
  ADD COLUMN "taxSource" "LessonTaxSource" NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "legacySeriesTaxExempt" BOOLEAN;
ALTER TABLE "lessons" ALTER COLUMN "taxSource" SET DEFAULT 'AUTOMATIC';

CREATE TABLE "student_lesson_tax_cutover" (
  "startedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("startedAt")
);

CREATE TABLE "student_lesson_tax_cutover_students" (
  "studentId" TEXT PRIMARY KEY,
  "tutorId" TEXT NOT NULL,
  "taxRuleRevision" INTEGER NOT NULL,
  "taxRule" "StudentTaxRuleMode"
);

CREATE TABLE "student_lesson_tax_cutover_lessons" (
  "lessonId" TEXT PRIMARY KEY,
  "studentId" TEXT NOT NULL,
  "tutorId" TEXT NOT NULL
);

INSERT INTO "student_lesson_tax_cutover" ("startedAt")
VALUES (date_trunc('milliseconds', CURRENT_TIMESTAMP AT TIME ZONE 'UTC'));

WITH "recurring_patterns" AS (
  SELECT "id", "tutorId", "studentId", "startTime", "status", "isTaxExempt",
    EXTRACT(DOW FROM "startTime") AS "weekday",
    EXTRACT(HOUR FROM "startTime") * 60 + EXTRACT(MINUTE FROM "startTime") AS "minuteOfDay"
  FROM "lessons"
  WHERE "isRecurring"
), "last_scheduled" AS (
  SELECT DISTINCT ON ("tutorId", "studentId", "weekday", "minuteOfDay")
    "tutorId", "studentId", "weekday", "minuteOfDay", "isTaxExempt"
  FROM "recurring_patterns"
  WHERE "status" = 'SCHEDULED'
  ORDER BY "tutorId", "studentId", "weekday", "minuteOfDay", "startTime" DESC, "id" DESC
)
UPDATE "lessons" AS lesson
SET "legacySeriesTaxExempt" = scheduled."isTaxExempt"
FROM "recurring_patterns" AS pattern
JOIN "last_scheduled" AS scheduled
  ON scheduled."tutorId" = pattern."tutorId"
  AND scheduled."studentId" IS NOT DISTINCT FROM pattern."studentId"
  AND scheduled."weekday" = pattern."weekday"
  AND scheduled."minuteOfDay" = pattern."minuteOfDay"
WHERE lesson."id" = pattern."id";

WITH "window" AS (
  SELECT "startedAt" - INTERVAL '720 hours' AS "from", "startedAt" AS "until"
  FROM "student_lesson_tax_cutover"
), "paid_flags" AS (
  SELECT lesson."studentId", lesson."tutorId", lesson."isTaxExempt"
  FROM "lessons" AS lesson
  CROSS JOIN "window" AS period
  WHERE lesson."studentId" IS NOT NULL
    AND lesson."isPaid"
    AND lesson."receivedAmount" > 0
    AND COALESCE(lesson."paymentDate", lesson."startTime") >= period."from"
    AND COALESCE(lesson."paymentDate", lesson."startTime") < period."until"
    AND NOT EXISTS (
      SELECT 1 FROM "payment_allocations" AS share WHERE share."lessonId" = lesson."id"
    )

  UNION ALL

  SELECT receipt."studentId", receipt."tutorId", COALESCE(lesson."isTaxExempt", share."isTaxExempt")
  FROM "payment_receipts" AS receipt
  JOIN "payment_allocations" AS share ON share."receiptId" = receipt."id"
  LEFT JOIN "lessons" AS lesson
    ON lesson."id" = share."lessonId"
    AND lesson."studentId" = receipt."studentId"
    AND lesson."tutorId" = receipt."tutorId"
  CROSS JOIN "window" AS period
  WHERE receipt."studentId" IS NOT NULL
    AND receipt."amount" > 0
    AND share."amount" > 0
    AND receipt."receivedAt" >= period."from"
    AND receipt."receivedAt" < period."until"
), "payment_results" AS (
  SELECT "studentId", "tutorId", bool_and("isTaxExempt") AS "allExempt"
  FROM "paid_flags"
  GROUP BY "studentId", "tutorId"
)
INSERT INTO "student_lesson_tax_cutover_students" ("studentId", "tutorId", "taxRuleRevision", "taxRule")
SELECT student."id", student."tutorId", student."taxRuleRevision",
  CASE WHEN result."allExempt" THEN 'WITHOUT_TAX'::"StudentTaxRuleMode" END
FROM "students" AS student
LEFT JOIN "payment_results" AS result
  ON result."studentId" = student."id" AND result."tutorId" = student."tutorId";

INSERT INTO "student_lesson_tax_cutover_lessons" ("lessonId", "studentId", "tutorId")
SELECT lesson."id", lesson."studentId", lesson."tutorId"
FROM "lessons" AS lesson
JOIN "student_lesson_tax_cutover_students" AS student
  ON student."studentId" = lesson."studentId" AND student."tutorId" = lesson."tutorId"
WHERE student."taxRule" = 'WITHOUT_TAX'
  AND NOT lesson."isPaid"
  AND NOT EXISTS (
    SELECT 1 FROM "payment_allocations" AS share WHERE share."lessonId" = lesson."id"
  );

COMMIT;
