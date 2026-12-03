import type { Lesson } from "@shared";

import { prepareFormData } from "./lessonForm.helpers";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

const isUnchanged = (value: unknown, initial: unknown) =>
  value instanceof Date && initial instanceof Date
    ? value.getTime() === initial.getTime()
    : value === initial;

export const rebaseLessonFormData = (
  current: LessonFormData,
  previous: Lesson,
  updated: Lesson
): LessonFormData => {
  const before = prepareFormData(previous);
  const latest = prepareFormData(updated);
  const merged = { ...latest };
  const keepEdit = <K extends keyof LessonFormData>(key: K) => {
    if (!isUnchanged(current[key], before[key])) merged[key] = current[key];
  };
  (Object.keys(current) as (keyof LessonFormData)[]).forEach(keepEdit);
  const { isPaid, paymentDate, receivedAmount } = latest;
  return { ...merged, isPaid, paymentDate, receivedAmount };
};
