import type { Lesson, Student } from "@prisma/client";

export type LessonTaxFields = Pick<Lesson, "isTaxExempt" | "taxSource">;
export type LessonTaxReadInput = LessonTaxFields &
  Pick<
    Lesson,
    | "legacySeriesTaxExempt"
    | "recurringOriginalStartTime"
    | "recurringOriginalDetails"
    | "recurringOriginalUnknown"
  >;
export type StudentTaxReadInput = Pick<Student, "taxRule" | "taxRuleRevision">;
