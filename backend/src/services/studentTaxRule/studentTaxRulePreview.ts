import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { TaxRulePreview } from "../../types";
import { toStudentTaxRule } from "../lessonTax";
import { TAX_RULE_LESSON_SELECT } from "./studentTaxRule.constants";
import { requireTaxRuleStudent, toTaxRuleLesson } from "./studentTaxRule.helpers";

export const loadStudentTaxRulePreview = (tutorId: string, studentId: string) =>
  prisma.$transaction(
    async (tx): Promise<TaxRulePreview> => {
      const student = await requireTaxRuleStudent(tx, tutorId, studentId);
      const asOf = new Date();
      const rows = await tx.lesson.findMany({
        where: { tutorId, studentId },
        orderBy: [{ startTime: "asc" }, { id: "asc" }],
        select: TAX_RULE_LESSON_SELECT,
      });

      return {
        studentId,
        taxRule: toStudentTaxRule(student.taxRule),
        taxRuleRevision: student.taxRuleRevision,
        asOf: asOf.toISOString(),
        lessons: rows.map(toTaxRuleLesson),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
  );
