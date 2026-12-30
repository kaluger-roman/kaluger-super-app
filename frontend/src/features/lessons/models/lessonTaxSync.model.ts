import { sample } from "effector";

import { lessonModel, studentModel } from "@entities";
import type { ConfirmStudentTaxRuleResult, Lesson } from "@shared";

export const lessonsAffectedByTaxRule = studentModel.studentTaxRuleConfirmed.filterMap(
  ({ changedLessonIds }) =>
    changedLessonIds.length ? { affectedLessonIds: changedLessonIds } : undefined
);

const withConfirmedTaxRule = (
  lesson: Lesson,
  changedIds: Set<string>,
  rule: ConfirmStudentTaxRuleResult
): Lesson => {
  const taxUpdatedAt = rule.changedLessonsUpdatedAt;
  if (
    !changedIds.has(lesson.id) ||
    !taxUpdatedAt ||
    (lesson.taxUpdatedAt ?? lesson.updatedAt) >= taxUpdatedAt
  ) {
    return lesson;
  }
  return {
    ...lesson,
    isTaxExempt: rule.taxRule === "withoutTax",
    ...(lesson.paymentAllocations && {
      paymentAllocations: lesson.paymentAllocations.map((allocation) =>
        allocation.taxIndependent
          ? allocation
          : { ...allocation, isTaxExempt: rule.taxRule === "withoutTax" }
      ),
    }),
    tax: { mode: rule.taxRule, source: "automatic" },
    taxUpdatedAt,
    inheritedTaxMode: rule.taxRule,
    inheritedTaxRuleRevision: rule.taxRuleRevision,
  };
};

const confirmedTaxRuleWithIds = studentModel.studentTaxRuleConfirmed.filterMap((rule) =>
  rule.changedLessonIds.length ? { rule, changedIds: new Set(rule.changedLessonIds) } : undefined
);

[
  lessonModel.$upcomingLessons,
  lessonModel.$completedLessons,
  lessonModel.$cancelledLessons,
  lessonModel.$allLessons,
  lessonModel.$weeklyLessons,
].forEach((list) => {
  sample({
    clock: confirmedTaxRuleWithIds,
    source: list,
    fn: (lessons, { changedIds, rule }) =>
      lessons.map((lesson) => withConfirmedTaxRule(lesson, changedIds, rule)),
    target: list,
  });
});

sample({
  clock: confirmedTaxRuleWithIds,
  source: lessonModel.$currentLesson,
  fn: (lesson, { changedIds, rule }) => lesson && withConfirmedTaxRule(lesson, changedIds, rule),
  target: lessonModel.$currentLesson,
});

sample({
  clock: confirmedTaxRuleWithIds,
  source: lessonModel.$scheduleLessons,
  fn: (groups, { changedIds, rule }) =>
    Object.fromEntries(
      Object.entries(groups).map(([day, lessons]) => [
        day,
        lessons.map((lesson) => withConfirmedTaxRule(lesson, changedIds, rule)),
      ])
    ),
  target: lessonModel.$scheduleLessons,
});
