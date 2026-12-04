import type { StudentTaxRuleMode } from "@prisma/client";
import type { LessonTaxMode, LessonTaxSavedMode, StudentTaxRule } from "../../types";
import { LESSON_TAX_SOURCES } from "./lessonTax.constants";
import type { LessonTaxFields, LessonTaxReadInput, StudentTaxReadInput } from "./lessonTax.types";

const toLessonTaxMode = (isTaxExempt: boolean): LessonTaxMode =>
  isTaxExempt ? "withoutTax" : "withTax";

export const toStudentTaxRule = (rule: StudentTaxRuleMode | null): StudentTaxRule =>
  rule === null ? "unset" : toLessonTaxMode(rule === "WITHOUT_TAX");

export const toStudentTaxRuleMode = (mode: LessonTaxMode): StudentTaxRuleMode =>
  mode === "withoutTax" ? "WITHOUT_TAX" : "WITH_TAX";

export const automaticLessonTax = (
  rule: StudentTaxRuleMode | null,
  legacySeriesTaxExempt: boolean | null = null
): LessonTaxFields => ({
  isTaxExempt: rule === null ? (legacySeriesTaxExempt ?? false) : rule === "WITHOUT_TAX",
  taxSource: "AUTOMATIC",
});

export const manualLessonTax = (isTaxExempt: boolean): LessonTaxFields => ({
  isTaxExempt,
  taxSource: "MANUAL",
});

export const toSavedLessonTax = ({
  isTaxExempt,
  taxSource,
}: LessonTaxFields): LessonTaxSavedMode => ({
  mode: toLessonTaxMode(isTaxExempt),
  source: LESSON_TAX_SOURCES[taxSource],
});

export const toTutorStudentTaxView = <T extends StudentTaxReadInput>({
  taxRule,
  ...student
}: T) => ({
  ...student,
  taxRule: toStudentTaxRule(taxRule),
});

export const toTutorLessonTaxView = <T extends LessonTaxReadInput>(
  {
    taxSource,
    legacySeriesTaxExempt,
    recurringOriginalStartTime,
    recurringOriginalDetails: _details,
    recurringOriginalUnknown,
    ...lesson
  }: T,
  student: StudentTaxReadInput | null
) => ({
  ...lesson,
  tax: toSavedLessonTax({ isTaxExempt: lesson.isTaxExempt, taxSource }),
  inheritedTaxMode: toLessonTaxMode(
    automaticLessonTax(student?.taxRule ?? null, legacySeriesTaxExempt).isTaxExempt
  ),
  inheritedTaxRuleRevision: student?.taxRuleRevision ?? null,
  isShiftedRecurringOccurrence: recurringOriginalStartTime !== null || recurringOriginalUnknown,
});
