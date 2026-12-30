import type {
  Lesson,
  CreateLessonDto,
  CreatePaymentReceiptDto,
  LessonTaxMode,
  LessonTaxSavedMode,
  Student,
  UpdateLessonDto,
} from "@shared";
import { toDateKey } from "@shared";

import { hasLinkedPayment, lessonBalance } from "./paymentRefunds.helpers";
import {
  parseReceivedAmount,
  roundLessonPrice,
  toReceivedAmountInput,
  validateReceivedAmount,
} from "./receivedAmount.helpers";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

export const isStudentChangeRestrictedByPayment = (lesson?: Lesson): boolean => {
  if (!lesson || !hasLinkedPayment(lesson)) return false;
  const allStandalone = lesson.paymentAllocations?.length
    ? lesson.paymentAllocations.every(({ isStandalone }) => isStandalone)
    : lesson.paymentReceiptStandalone === true;
  return !allStandalone || Boolean(lesson.studentId && (lesson.refundedAmount ?? 0) > 0);
};

export const prepareFormData = (lesson?: Lesson): LessonFormData => {
  if (lesson) {
    return {
      subject: lesson.subject,
      lessonType: lesson.lessonType,
      description: lesson.description || "",
      startTime: new Date(lesson.startTime),
      endTime: new Date(lesson.endTime),
      price: lesson.price?.toString() || "",
      studentId: lesson.studentId ?? "",
      withoutStudent: !lesson.studentId,
      prospectName: lesson.prospectName ?? "",
      prospectPhone: lesson.prospectPhone ?? "",
      prospectContactMethod: lesson.prospectContactMethod ?? "",
      homework: lesson.homework || "",
      notes: lesson.notes || "",
      isRecurring: lesson.isRecurring || false,
      isPaid: lesson.isPaid || false,
      isHomeworkSentByTeacher: lesson.isHomeworkSentByTeacher || false,
      paymentDate: lesson.paymentDate ? toDateKey(lesson.paymentDate) : undefined,
      receivedAmount: lesson.isPaid
        ? toReceivedAmountInput(lesson.receivedAmount ?? lesson.price ?? 0)
        : "",
    };
  }

  const now = new Date();
  const endTime = new Date(now.getTime() + 60 * 60 * 1000);

  return {
    subject: "PHYSICS",
    lessonType: "EGE",
    description: "",
    startTime: now,
    endTime,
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
    paymentDate: undefined,
    receivedAmount: "",
  };
};

export const resolveLessonInheritedTaxMode = (
  student: Student | undefined,
  studentId: string,
  lesson?: Lesson
): LessonTaxMode => {
  const inheritedMode = lesson?.studentId === studentId ? lesson.inheritedTaxMode : undefined;
  const rule = student?.taxRule;
  if (!rule || rule === "unset") return inheritedMode ?? "withTax";
  const cachedRevision = student?.taxRuleRevision ?? -1;
  const lessonRevision = lesson?.inheritedTaxRuleRevision ?? -1;
  return inheritedMode && cachedRevision <= lessonRevision ? inheritedMode : rule;
};

export const getSavedLessonTax = (lesson: Lesson): LessonTaxSavedMode =>
  lesson.tax ?? { mode: lesson.isTaxExempt ? "withoutTax" : "withTax", source: "legacy" };

export const getFormReceivedAmountError = (
  formData: LessonFormData,
  lesson?: Lesson
): string | null =>
  formData.isPaid && !hasLinkedPayment(lesson)
    ? validateReceivedAmount(formData.receivedAmount)
    : null;

export const validateFormData = (
  formData: LessonFormData,
  lesson?: Lesson
): { isValid: boolean; errors: Record<string, string> } => {
  const errors: Record<string, string> = {};

  if (formData.withoutStudent) {
    if (!formData.prospectName.trim()) {
      errors.prospectName = "Укажите имя ученика";
    }
  } else if (!formData.studentId) {
    errors.studentId = "Выберите ученика";
  }

  if (formData.startTime >= formData.endTime) {
    errors.endTime = "Время окончания должно быть позже времени начала";
  }

  if (formData.price && (isNaN(Number(formData.price)) || Number(formData.price) < 0)) {
    errors.price = "Цена должна быть положительным числом";
  }

  const receivedAmountError = getFormReceivedAmountError(formData, lesson);
  if (receivedAmountError) {
    errors.receivedAmount = receivedAmountError;
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

export const canSubmitLessonForm = (formData: LessonFormData, lesson?: Lesson): boolean =>
  (formData.withoutStudent ? Boolean(formData.prospectName.trim()) : Boolean(formData.studentId)) &&
  getFormReceivedAmountError(formData, lesson) === null;

export const applyWithoutStudentRules = (
  formData: LessonFormData,
  field: string,
  editingLesson?: Lesson
): LessonFormData => {
  if (field !== "withoutStudent") return formData;

  if (formData.withoutStudent) {
    return {
      ...formData,
      studentId: "",
      isRecurring: false,
      price: "0",
      taxChoice: formData.taxChoice === "inherited" ? undefined : formData.taxChoice,
    };
  }

  return {
    ...formData,
    prospectName: "",
    prospectPhone: "",
    prospectContactMethod: "",
    // При редактировании существующего пробного урока цена сохраняется —
    // иначе автозаполнение ставкой ученика молча подменит цену при привязке.
    price: !editingLesson && formData.price === "0" ? "" : formData.price,
  };
};

export const getLessonWithFormPayment = (
  lesson: Lesson,
  formData: LessonFormData,
  pendingReceipt?: CreatePaymentReceiptDto | null
): Lesson => {
  const candidatePrice = Number(formData.price);
  const price =
    formData.price && Number.isFinite(candidatePrice) && candidatePrice >= 0
      ? roundLessonPrice(candidatePrice)
      : lesson.price;
  const amount =
    validateReceivedAmount(formData.receivedAmount) === null
      ? parseReceivedAmount(formData.receivedAmount)
      : lesson.receivedAmount;
  const base = hasLinkedPayment(lesson)
    ? { ...lesson, price }
    : {
        ...lesson,
        price,
        isPaid: formData.isPaid,
        paymentDate: formData.paymentDate,
        receivedAmount: formData.isPaid ? amount : null,
      };
  const share = pendingReceipt?.allocations.find(({ lessonId }) => lessonId === lesson.id);
  if (!share) return base;
  const received = base.isPaid ? (base.receivedAmount ?? base.price ?? 0) : 0;
  return {
    ...base,
    isPaid: true,
    receivedAmount: (Math.round(received * 100) + share.amountKopecks) / 100,
  };
};

export const getFormRemainderExpectation = (
  lesson: Lesson,
  formData: LessonFormData,
  pendingReceipt?: CreatePaymentReceiptDto | null
): boolean => {
  if (formData.paymentRemainderExpected !== undefined) return formData.paymentRemainderExpected;
  const before = lessonBalance(lesson);
  const projected = lessonBalance(getLessonWithFormPayment(lesson, formData, pendingReceipt));
  const changedPayment = !lesson.isPaid || before.retained !== projected.retained;
  const reopenedByPrice = hasPriceChanged(lesson, formData) && before.remaining === 0;
  return Boolean(lesson.paymentRemainderExpected || changedPayment || reopenedByPrice);
};

const prepareRemainderExpectation = (
  formData: LessonFormData,
  lesson?: Lesson,
  pendingReceipt?: CreatePaymentReceiptDto | null
) => {
  if (!lesson || typeof formData.paymentRemainderExpected !== "boolean") return {};
  const projected = getLessonWithFormPayment(lesson, formData, pendingReceipt);
  return projected.isPaid && lessonBalance(projected).remaining > 0
    ? {
        paymentRemainderExpected: formData.paymentRemainderExpected,
        ...(!pendingReceipt && { expectedPaymentUpdatedAt: lesson.updatedAt }),
      }
    : {};
};

const preparePaymentUpdate = (formData: LessonFormData, lesson?: Lesson) => {
  const { isPaid, paymentDate } = formData;
  const initial = lesson ? prepareFormData(lesson) : null;
  const receivedAmount = isPaid ? parseReceivedAmount(formData.receivedAmount) : undefined;
  const dateChanged = Boolean(paymentDate && paymentDate !== initial?.paymentDate);
  const amountChanged =
    isPaid && (!initial?.isPaid || receivedAmount !== parseReceivedAmount(initial.receivedAmount));
  const changed = isPaid !== initial?.isPaid || dateChanged || amountChanged;
  return {
    ...(changed && { isPaid, ...(lesson && { expectedPaymentUpdatedAt: lesson.updatedAt }) }),
    ...(paymentDate && dateChanged && { paymentDate: new Date(paymentDate).toISOString() }),
    ...(amountChanged && { receivedAmount }),
  };
};

export const prepareSubmitData = (
  formData: LessonFormData,
  {
    lesson,
    managedPayment = false,
    pendingReceipt,
  }: {
    lesson?: Lesson;
    managedPayment?: boolean;
    pendingReceipt?: CreatePaymentReceiptDto | null;
  } = {}
): UpdateLessonDto => ({
  subject: formData.subject as CreateLessonDto["subject"],
  lessonType: formData.lessonType as CreateLessonDto["lessonType"],
  // null, not undefined: undefined is dropped from JSON and the server keeps
  // the old value — clearing a field in the edit form would not persist.
  description: formData.description.trim() ? formData.description : null,
  ...((!lesson || formData.startTime.getTime() !== new Date(lesson.startTime).getTime()) && {
    startTime: formData.startTime.toISOString(),
  }),
  ...((!lesson || formData.endTime.getTime() !== new Date(lesson.endTime).getTime()) && {
    endTime: formData.endTime.toISOString(),
  }),
  ...(formData.price &&
    (!lesson ||
      hasPriceChanged(lesson, formData) ||
      (!lesson.studentId && !formData.withoutStudent && formData.studentId)) && {
      price: Number(formData.price),
    }),
  ...(formData.withoutStudent
    ? {
        prospectName: formData.prospectName.trim(),
        prospectPhone: formData.prospectPhone.trim() || undefined,
        prospectContactMethod: formData.prospectContactMethod || undefined,
      }
    : { studentId: formData.studentId, isRecurring: formData.isRecurring || undefined }),
  homework: formData.homework.trim() ? formData.homework : null,
  notes: formData.notes.trim() ? formData.notes : null,
  isHomeworkSentByTeacher: formData.isHomeworkSentByTeacher,
  ...(formData.taxChoice &&
    (formData.taxChoice !== "inherited" || (!formData.withoutStudent && formData.studentId)) && {
      taxChoice: formData.taxChoice,
    }),
  ...(!managedPayment && !hasLinkedPayment(lesson) && preparePaymentUpdate(formData, lesson)),
  ...prepareRemainderExpectation(formData, lesson, pendingReceipt),
});

export const hasTimeChanged = (lesson: Lesson, formData: LessonFormData): boolean => {
  const oldStart = new Date(lesson.startTime).toISOString();
  const oldEnd = new Date(lesson.endTime).toISOString();
  const newStart = formData.startTime.toISOString();
  const newEnd = formData.endTime.toISOString();
  return oldStart !== newStart || oldEnd !== newEnd;
};

export const hasPriceChanged = (lesson: Lesson, formData: LessonFormData): boolean => {
  const oldPrice = lesson.price == null ? null : Number(lesson.price);
  const newPrice = formData.price ? Number(formData.price) : null;
  return oldPrice !== newPrice;
};

export const shouldConfirmTimeChange = (state: {
  formData: LessonFormData;
  editingLesson: Lesson | undefined;
}): boolean =>
  Boolean(
    state.editingLesson !== undefined &&
    state.editingLesson.isRecurring &&
    !state.editingLesson.isShiftedRecurringOccurrence &&
    state.editingLesson.status === "SCHEDULED" &&
    hasTimeChanged(state.editingLesson, state.formData)
  );

export const shouldConfirmPriceChange = (state: {
  formData: LessonFormData;
  editingLesson: Lesson | undefined;
}): boolean =>
  Boolean(
    state.editingLesson !== undefined &&
    state.editingLesson.isRecurring &&
    !state.editingLesson.isShiftedRecurringOccurrence &&
    state.editingLesson.status === "SCHEDULED" &&
    !hasTimeChanged(state.editingLesson, state.formData) &&
    hasPriceChanged(state.editingLesson, state.formData)
  );

export const shouldUpdateDirectly = (state: {
  formData: LessonFormData;
  editingLesson: Lesson | undefined;
}): state is { formData: LessonFormData; editingLesson: Lesson } =>
  state.editingLesson !== undefined &&
  (!state.editingLesson.isRecurring ||
    state.editingLesson.isShiftedRecurringOccurrence ||
    state.editingLesson.status !== "SCHEDULED" ||
    (!hasTimeChanged(state.editingLesson, state.formData) &&
      !hasPriceChanged(state.editingLesson, state.formData)));

export const clearFieldError = (
  errors: Record<string, string>,
  field: string
): Record<string, string> => {
  const newErrors = { ...errors };
  if (newErrors[field]) {
    delete newErrors[field];
  }
  return newErrors;
};

export const updateFormField = (
  formData: LessonFormData,
  field: string,
  value: unknown
): LessonFormData => ({
  ...formData,
  [field]: value,
});

export const applyHourlyRateAutofill = (
  formData: LessonFormData,
  students: Student[],
  archivedStudents: Student[]
): LessonFormData => {
  if (!formData.studentId || formData.price) return formData;
  const student =
    students.find((s) => s.id === formData.studentId) ??
    archivedStudents.find((s) => s.id === formData.studentId);
  if (!student?.hourlyRate) return formData;
  return { ...formData, price: String(student.hourlyRate) };
};

export const updateFormDate = (
  formData: LessonFormData,
  field: "startTime" | "endTime",
  value: Date | null
): LessonFormData => {
  if (!value) return formData;

  const newData = { ...formData, [field]: value };

  if (field === "startTime") {
    let duration = formData.endTime.getTime() - formData.startTime.getTime();
    if (!duration || duration <= 0) {
      duration = 60 * 60 * 1000;
    }
    newData.endTime = new Date(value.getTime() + duration);
  }

  return newData;
};
