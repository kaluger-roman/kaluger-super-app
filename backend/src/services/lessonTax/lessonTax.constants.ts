import type { LessonTaxSource as PrismaLessonTaxSource } from "@prisma/client";
import type { LessonTaxSource } from "../../types";

export const LESSON_TAX_SOURCES: Record<PrismaLessonTaxSource, LessonTaxSource> = {
  AUTOMATIC: "automatic",
  MANUAL: "manual",
  LEGACY: "legacy",
};
