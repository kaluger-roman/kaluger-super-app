export type LessonTaxMode = "withTax" | "withoutTax";
export type StudentTaxRule = LessonTaxMode | "unset";
export type LessonTaxSource = "automatic" | "manual" | "legacy";
export type LessonTaxSavedMode = { mode: LessonTaxMode; source: LessonTaxSource };

export type LessonTaxChoice = LessonTaxMode | "inherited";
