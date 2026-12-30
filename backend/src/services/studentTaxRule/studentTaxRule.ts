import type { Prisma } from "@prisma/client";
import { lockLessons, withLessonWriteTransaction } from "../../lib/lessonWriteTransaction";
import type { ConfirmTaxRuleRequest, ConfirmTaxRuleResponse } from "../../types";
import { StudentTaxRuleError } from "../../utils";
import { automaticLessonTax, toStudentTaxRuleMode } from "../lessonTax";
import { TAX_RULE_LESSON_BATCH_SIZE, TAX_RULE_LESSON_SELECT } from "./studentTaxRule.constants";
import {
  affectedPaymentKeys,
  canSelectTaxRuleLesson,
  requireTaxRuleStudent,
  taxRuleConflict,
  toTaxRuleLesson,
} from "./studentTaxRule.helpers";

const verifySelection = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentId: string,
  command: ConfirmTaxRuleRequest
) => {
  const revisions = new Map(command.lessons.map(({ id, revision }) => [id, revision]));
  const ids = [...revisions.keys()].sort();
  const changedLessonIds: string[] = [];
  let latestChangedLessonTime = 0;
  const affectedPayments = new Set<string>();

  for (let offset = 0; offset < ids.length; offset += TAX_RULE_LESSON_BATCH_SIZE) {
    const batch = ids.slice(offset, offset + TAX_RULE_LESSON_BATCH_SIZE);
    await lockLessons(tx, tutorId, batch);
    const rows = await tx.lesson.findMany({
      where: { id: { in: batch }, tutorId, studentId },
      orderBy: { id: "asc" },
      select: TAX_RULE_LESSON_SELECT,
    });
    if (rows.length !== batch.length) throw taxRuleConflict();

    for (const row of rows) {
      const lesson = toTaxRuleLesson(row);
      if (
        lesson.revision !== revisions.get(lesson.id) ||
        !canSelectTaxRuleLesson(lesson, command)
      ) {
        throw taxRuleConflict();
      }

      const modeChanges = lesson.tax.mode !== command.taxRule;
      if (modeChanges || lesson.tax.source !== "automatic") {
        changedLessonIds.push(lesson.id);
        latestChangedLessonTime = Math.max(latestChangedLessonTime, row.updatedAt.getTime());
      }
      if (modeChanges) {
        for (const payment of affectedPaymentKeys(lesson)) affectedPayments.add(payment);
      }
    }
  }

  const affectedPaymentCount = affectedPayments.size;
  if (
    changedLessonIds.length !== command.expectedChangedLessonCount ||
    affectedPaymentCount !== command.expectedAffectedPaymentCount
  ) {
    throw taxRuleConflict();
  }
  return { changedLessonIds, affectedPaymentCount, latestChangedLessonTime };
};

export const applyStudentTaxRule = (
  tutorId: string,
  studentId: string,
  command: ConfirmTaxRuleRequest
) =>
  withLessonWriteTransaction(tutorId, async (tx): Promise<ConfirmTaxRuleResponse> => {
    const current = await requireTaxRuleStudent(tx, tutorId, studentId);
    if (current.taxRuleRevision !== command.expectedRuleRevision) throw taxRuleConflict();
    const taxRule = toStudentTaxRuleMode(command.taxRule);
    if (current.taxRule === taxRule) {
      throw new StudentTaxRuleError(400, "Выберите новый налоговый режим");
    }

    const { latestChangedLessonTime, ...changes } = await verifySelection(
      tx,
      tutorId,
      studentId,
      command
    );
    const result = await tx.student.updateMany({
      where: { id: studentId, tutorId, taxRuleRevision: current.taxRuleRevision },
      data: { taxRule, taxRuleRevision: { increment: 1 } },
    });
    if (result.count !== 1) throw taxRuleConflict();

    const updatedAt = new Date(Math.max(Date.now(), latestChangedLessonTime + 1));
    for (
      let offset = 0;
      offset < changes.changedLessonIds.length;
      offset += TAX_RULE_LESSON_BATCH_SIZE
    ) {
      const ids = changes.changedLessonIds.slice(offset, offset + TAX_RULE_LESSON_BATCH_SIZE);
      await tx.lesson.updateMany({
        where: { id: { in: ids }, tutorId, studentId },
        data: { ...automaticLessonTax(taxRule), updatedAt },
      });
    }

    return {
      studentId,
      taxRule: command.taxRule,
      taxRuleRevision: current.taxRuleRevision + 1,
      changedLessonsUpdatedAt: changes.changedLessonIds.length ? updatedAt.toISOString() : null,
      ...changes,
    };
  });
