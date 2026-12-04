import { createEvent, sample } from "effector";

import type { ConfirmStudentTaxRuleResult, StudentTaxRuleSnapshot } from "@shared";

import * as studentModel from "./student.model";
import { applyStudentTaxRule } from "./studentTaxRule.helpers";

export const studentTaxRuleUpdated = createEvent<StudentTaxRuleSnapshot>();
export const studentTaxRuleConfirmed = createEvent<ConfirmStudentTaxRuleResult>();

sample({ clock: studentTaxRuleConfirmed, target: studentTaxRuleUpdated });

sample({
  clock: studentTaxRuleUpdated,
  source: studentModel.$students,
  fn: (students, snapshot) => students.map((student) => applyStudentTaxRule(student, snapshot)),
  target: studentModel.$students,
});
sample({
  clock: studentTaxRuleUpdated,
  source: studentModel.$archivedStudents,
  fn: (students, snapshot) => students.map((student) => applyStudentTaxRule(student, snapshot)),
  target: studentModel.$archivedStudents,
});
sample({
  clock: studentTaxRuleUpdated,
  source: studentModel.$currentStudent,
  fn: (student, snapshot) => student && applyStudentTaxRule(student, snapshot),
  target: studentModel.$currentStudent,
});
