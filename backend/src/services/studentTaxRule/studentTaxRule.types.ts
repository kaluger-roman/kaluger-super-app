import type { Prisma } from "@prisma/client";
import type { TAX_RULE_LESSON_SELECT } from "./studentTaxRule.constants";

export type TaxRuleLessonRow = Prisma.LessonGetPayload<{ select: typeof TAX_RULE_LESSON_SELECT }>;
