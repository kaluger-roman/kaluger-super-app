import { combine, createStore, createEvent, sample } from "effector";
import { createGate } from "effector-react";

import { lessonModel, studentModel } from "@entities";
import type { CreateLessonDto, Lesson } from "@shared";

import {
  applyHourlyRateAutofill,
  applyWithoutStudentRules,
  canSubmitLessonForm,
  getFormReceivedAmountError,
  prepareFormData,
  validateFormData,
  prepareSubmitData,
  shouldConfirmTimeChange,
  shouldConfirmPriceChange,
  shouldUpdateDirectly,
  clearFieldError,
  updateFormField,
  updateFormDate,
} from "./lessonForm.helpers";
import * as lessonFormDraftModel from "./lessonFormDraft.model";
import { getLessonPaymentPreview } from "./lessonFormReceipt.helpers";
import * as lessonFormReceiptModel from "./lessonFormReceipt.model";
import type { LessonFormData, ConfirmDialogData } from "../ui/LessonForm/LessonForm.types";

const { $editingLesson, $formData, fieldChanged, formOpened } = lessonFormDraftModel;

export const LessonFormGate = createGate<{ lesson?: Lesson; open: boolean }>();

export const $errors = createStore<Record<string, string>>({});

export const $canSubmit = combine(
  $formData,
  $editingLesson,
  lessonFormReceiptModel.$pendingReceiptValid,
  (form, lesson, validReceipt) => validReceipt && canSubmitLessonForm(form, lesson)
);

export const $receivedAmountError = combine($formData, $editingLesson, getFormReceivedAmountError);

export const $paymentPreview = combine(
  $editingLesson,
  $formData,
  lessonFormReceiptModel.$pendingReceipt,
  lessonFormReceiptModel.$pendingReceiptValid,
  getLessonPaymentPreview
);

const emptyConfirmation: ConfirmDialogData = {
  open: false,
  title: "",
  message: "",
  action: () => undefined,
};
export const $confirmDialog = createStore(emptyConfirmation);

export const dateChanged = createEvent<{ field: "startTime" | "endTime"; value: Date | null }>();
export const formSubmitted = createEvent();
export const confirmDialogOpened = createEvent<ConfirmDialogData>();
export const confirmDialogClosed = createEvent();
export const confirmActionTriggered = createEvent();

sample({
  clock: formOpened,
  filter: ({ open }) => open,
  fn: ({ lesson }) => prepareFormData(lesson),
  target: $formData,
});

sample({
  clock: formOpened,
  filter: ({ open }) => open,
  fn: ({ lesson }) => lesson,
  target: $editingLesson,
});

sample({
  clock: formOpened,
  filter: ({ open }) => open,
  fn: () => ({}),
  target: $errors,
});

sample({
  clock: fieldChanged,
  source: { formData: $formData, errors: $errors },
  fn: ({ errors }, { field }) => clearFieldError(errors, field),
  target: $errors,
});

sample({
  clock: fieldChanged,
  source: {
    formData: $formData,
    students: studentModel.$students,
    archivedStudents: studentModel.$archivedStudents,
    editingLesson: $editingLesson,
  },
  fn: ({ formData, students, archivedStudents, editingLesson }, { field, value }) => {
    const updated = applyWithoutStudentRules(
      updateFormField(formData, field, value),
      field,
      editingLesson
    );
    return field === "studentId" || field === "withoutStudent"
      ? applyHourlyRateAutofill(updated, students, archivedStudents)
      : updated;
  },
  target: $formData,
});

sample({
  clock: dateChanged,
  source: $formData,
  fn: (formData, { field, value }) => updateFormDate(formData, field, value),
  target: $formData,
});

sample({
  clock: confirmDialogOpened,
  target: $confirmDialog,
});

sample({
  clock: confirmDialogClosed,
  source: $confirmDialog,
  fn: (dialog) => ({ ...dialog, open: false }),
  target: $confirmDialog,
});

const validated = sample({
  clock: formSubmitted,
  source: {
    formData: $formData,
    editingLesson: $editingLesson,
    isLoading: lessonModel.$lessonApiIsLoading,
    savingReceipt: lessonFormReceiptModel.saveLessonWithReceiptFx.pending,
  },
  filter: ({ isLoading, savingReceipt }) => !isLoading && !savingReceipt,
  fn: ({ formData, editingLesson }) => validateFormData(formData, editingLesson),
});

sample({
  clock: validated,
  filter: (result: ReturnType<typeof validateFormData>) => !result.isValid,
  fn: (result: ReturnType<typeof validateFormData>) => result.errors,
  target: $errors,
});

const validFormSubmit = sample({
  clock: validated,
  source: { formData: $formData, editingLesson: $editingLesson },
  filter: (_, result: ReturnType<typeof validateFormData>) => result.isValid,
});

sample({
  clock: validFormSubmit,
  filter: (state: { formData: LessonFormData; editingLesson: Lesson | undefined }) =>
    state.editingLesson === undefined,
  fn: (state: { formData: LessonFormData; editingLesson: Lesson | undefined }) =>
    prepareSubmitData(state.formData) as CreateLessonDto,
  target: lessonModel.addLesson,
});

sample({
  clock: validFormSubmit,
  filter: shouldConfirmTimeChange,
  fn: () => ({
    open: true,
    title: "Изменение времени регулярного урока",
    message:
      "Вы уверены? Время будет изменено у всех ещё несостоявшихся запланированных и не перенесённых регулярных уроков в этой серии.",
    action: () => confirmActionTriggered(),
  }),
  target: $confirmDialog,
});

sample({
  clock: validFormSubmit,
  filter: shouldConfirmPriceChange,
  fn: () => ({
    open: true,
    title: "Изменение цены регулярного урока",
    message:
      "Вы уверены? Цена будет изменена у всех ещё несостоявшихся запланированных и не перенесённых регулярных уроков в этой серии.",
    action: () => confirmActionTriggered(),
  }),
  target: $confirmDialog,
});

const directUpdate = sample({ clock: validFormSubmit, filter: shouldUpdateDirectly });

sample({
  clock: [directUpdate, confirmActionTriggered],
  source: { formData: $formData, editingLesson: $editingLesson },
  filter: (state): state is { formData: LessonFormData; editingLesson: Lesson } =>
    state.editingLesson !== undefined,
  target: lessonFormReceiptModel.lessonUpdateRequested,
});

sample({
  clock: confirmActionTriggered,
  fn: () => emptyConfirmation,
  target: $confirmDialog,
});
