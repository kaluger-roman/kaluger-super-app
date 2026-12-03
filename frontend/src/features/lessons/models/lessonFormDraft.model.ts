import { createEvent, createStore } from "effector";

import type { Lesson } from "@shared";

import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

export const $formData = createStore<LessonFormData>({
  subject: "PHYSICS",
  lessonType: "EGE",
  description: "",
  startTime: new Date(),
  endTime: new Date(Date.now() + 60 * 60 * 1000),
  price: "",
  studentId: "",
  withoutStudent: false,
  prospectName: "",
  prospectPhone: "",
  prospectContactMethod: "",
  homework: "",
  notes: "",
  isRecurring: false,
  isPaid: false,
  isHomeworkSentByTeacher: false,
  isTaxExempt: false,
  paymentDate: undefined,
  receivedAmount: "",
});

export const $editingLesson = createStore<Lesson | undefined>(undefined, { skipVoid: false });

export const formOpened = createEvent<{ lesson?: Lesson; open: boolean }>();
export const fieldChanged = createEvent<{ field: string; value: unknown }>();
