BEGIN;

DO $$
BEGIN
  LOCK TABLE "students", "lessons", "payment_allocations" IN SHARE ROW EXCLUSIVE MODE;

  IF to_regclass(format('%I.%I', current_schema(), 'student_lesson_tax_cutover')) IS NULL THEN
    RETURN;
  END IF;

  WITH "changed_students" AS (
    UPDATE "students" AS student
    SET "taxRule" = snapshot."taxRule",
      "taxRuleRevision" = student."taxRuleRevision" + 1,
      "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
    FROM "student_lesson_tax_cutover_students" AS snapshot
    WHERE student."id" = snapshot."studentId"
      AND student."tutorId" = snapshot."tutorId"
      AND snapshot."taxRule" = 'WITHOUT_TAX'
      AND student."taxRule" IS NULL
      AND student."taxRuleRevision" = snapshot."taxRuleRevision"
    RETURNING student."id", student."tutorId"
  )
  UPDATE "lessons" AS lesson
  SET "isTaxExempt" = true,
    "taxSource" = 'AUTOMATIC',
    "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
  FROM "student_lesson_tax_cutover_lessons" AS snapshot
  JOIN "changed_students" AS student
    ON student."id" = snapshot."studentId" AND student."tutorId" = snapshot."tutorId"
  WHERE lesson."id" = snapshot."lessonId"
    AND lesson."studentId" = snapshot."studentId"
    AND lesson."tutorId" = snapshot."tutorId"
    AND lesson."taxSource" = 'LEGACY'
    AND NOT lesson."isPaid"
    AND NOT EXISTS (
      SELECT 1 FROM "payment_allocations" AS share WHERE share."lessonId" = lesson."id"
    );

  DROP TABLE "student_lesson_tax_cutover_lessons", "student_lesson_tax_cutover_students", "student_lesson_tax_cutover";
END $$;

COMMIT;
