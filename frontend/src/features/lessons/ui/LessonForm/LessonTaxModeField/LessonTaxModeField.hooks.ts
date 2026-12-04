import { useUnit } from "effector-react";

import { studentModel, useIsTaxEnabled } from "@entities";
import type { Lesson } from "@shared";

import {
  getSavedLessonTax,
  resolveLessonInheritedTaxMode,
} from "../../../models/lessonForm.helpers";
import type { LessonFormData } from "../LessonForm.types";
import type { LessonTaxFormChoice } from "./LessonTaxModeField.types";

export const useLessonFormTax = (
  { studentId, withoutStudent, taxChoice }: LessonFormData,
  lesson?: Lesson
) => {
  const isTaxEnabled = useIsTaxEnabled();
  const students = useUnit(studentModel.$students);
  const archives = useUnit(studentModel.$archivedStudents);
  const hasStudent = !withoutStudent && Boolean(studentId);
  const student =
    students.find(({ id }) => id === studentId) ?? archives.find(({ id }) => id === studentId);
  const explicitChoice = taxChoice === "inherited" && !hasStudent ? undefined : taxChoice;
  const value: LessonTaxFormChoice = explicitChoice ?? (lesson || !hasStudent ? "" : "inherited");

  return {
    isTaxEnabled,
    value,
    inheritedMode: resolveLessonInheritedTaxMode(student, studentId, lesson),
    saved: lesson ? getSavedLessonTax(lesson) : undefined,
    hasStudent,
  };
};
