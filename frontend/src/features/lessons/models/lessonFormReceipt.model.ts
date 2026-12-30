import { combine, createEffect, createEvent, createStore, sample } from "effector";

import { canApplyLessonUpdate, lessonModel } from "@entities";
import { extractAxiosError, lessonsApi } from "@shared";
import type { CreatePaymentReceiptDto, Lesson } from "@shared";

import { prepareSubmitData } from "./lessonForm.helpers";
import { canStageLessonReceipt, rebaseLessonFormData } from "./lessonFormDraft.helpers";
import * as lessonFormDraftModel from "./lessonFormDraft.model";
import { prepareEditorReceiptSave } from "./lessonFormReceipt.helpers";
import type { LessonPaymentAttempt, SaveLessonWithReceipt } from "./lessonFormReceipt.types";
import * as lessonsEditDialogModel from "./lessonsEditDialog.model";
import { isPaymentReceiptConflict } from "./paymentReceiptEditor.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import { canRecordLessonReceipt, hasLinkedPayment } from "./paymentRefunds.helpers";
import * as paymentWizardSubmitModel from "./paymentWizardSubmit.model";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

const { $editingLesson, $formData, fieldChanged, formOpened } = lessonFormDraftModel;

export const $pendingReceipt = createStore<CreatePaymentReceiptDto | null>(null);
export const $error = createStore<string | null>(null);
const $canStageReceipt = combine(
  $editingLesson,
  $formData,
  (lesson, form) => lesson !== undefined && canStageLessonReceipt(lesson, form)
);
export const $pendingReceiptValid = combine(
  $pendingReceipt,
  $canStageReceipt,
  (receipt, compatible) => receipt === null || compatible
);
export const $canAddReceipt = combine(
  $canStageReceipt,
  $editingLesson,
  $pendingReceipt,
  (compatible, lesson, pending) => compatible && Boolean(lesson?.isPaid) && pending === null
);
const $attempt = createStore<LessonPaymentAttempt | null>(null);

export const editorPaymentReset = createEvent();
export const editorStudentChanged = createEvent<string | null>();
export const lessonUpdateRequested = createEvent<{
  formData: LessonFormData;
  editingLesson: Lesson;
}>();

export const saveLessonWithReceiptFx = createEffect(
  ({ lesson, data, paymentReceipt }: SaveLessonWithReceipt) =>
    lessonsApi.updateWithReceipt(lesson.id, data, paymentReceipt)
);

const refreshedEditorPayment = sample({
  clock: paymentReceiptsModel.receiptLessonRefreshed,
  source: { previous: $editingLesson, form: $formData },
  filter: ({ previous }, updated) => canApplyLessonUpdate(previous, updated),
  fn: ({ previous, form }, lesson) => ({
    lesson,
    form: rebaseLessonFormData(form, previous ?? lesson, lesson),
  }),
});
sample({ clock: refreshedEditorPayment, fn: ({ lesson }) => lesson, target: $editingLesson });
sample({ clock: refreshedEditorPayment, fn: ({ form }) => form, target: $formData });

const replacedPaymentDraft = sample({
  clock: refreshedEditorPayment,
  source: $pendingReceipt,
  filter: (pending, { lesson }) =>
    pending !== null &&
    (!canRecordLessonReceipt(lesson) ||
      lesson.studentId !== pending.studentId ||
      pending.allocations.some(
        ({ lessonId, expectedUpdatedAt }) =>
          lessonId === lesson.id && expectedUpdatedAt !== lesson.updatedAt
      )),
  fn: (_, { lesson }) => lesson,
});
sample({ clock: replacedPaymentDraft, fn: () => null, target: [$pendingReceipt, $attempt] });
sample({
  clock: replacedPaymentDraft,
  fn: (lesson) => {
    if (!canRecordLessonReceipt(lesson)) return "Этот урок больше недоступен для новой оплаты.";
    return "Данные урока изменились. Выберите уроки заново и проверьте остаток.";
  },
  target: $error,
});

const formPaymentChanged = sample({
  clock: fieldChanged,
  filter: ({ field }) => ["isPaid", "receivedAmount", "paymentDate"].includes(field),
});
sample({
  clock: [formOpened, formPaymentChanged],
  target: editorPaymentReset,
});
sample({
  clock: fieldChanged,
  filter: ({ field }) => field === "studentId" || field === "withoutStudent",
  fn: ({ field, value }) => (field === "studentId" && typeof value === "string" ? value : null),
  target: editorStudentChanged,
});

const editorReceipt = sample({
  clock: paymentWizardSubmitModel.receiptDraftStaged,
  source: {
    lesson: $editingLesson,
    open: lessonsEditDialogModel.$isDialogOpen,
    compatible: $canStageReceipt,
  },
  filter: ({ lesson, open }, { lessonId }) => Boolean(open && lesson?.id === lessonId),
  fn: ({ lesson, compatible }, { paymentReceipt }) => ({
    paymentReceipt,
    compatible: compatible && lesson?.studentId === paymentReceipt.studentId,
  }),
});
const acceptedReceipt = editorReceipt.filterMap(({ paymentReceipt, compatible }) =>
  compatible ? paymentReceipt : undefined
);
sample({ clock: acceptedReceipt, target: $pendingReceipt });
sample({
  clock: editorReceipt,
  filter: ({ compatible }) => !compatible,
  fn: () => "Оплата урока или ученик изменились. Добавьте оплату ещё раз.",
  target: $error,
});

const studentMismatch = sample({
  clock: editorStudentChanged,
  source: $pendingReceipt,
  filter: (receipt, id) => receipt !== null && receipt.studentId !== id,
});

sample({
  clock: [editorPaymentReset, studentMismatch, lessonsEditDialogModel.dialogClosed],
  fn: () => null,
  target: [$pendingReceipt, $attempt, $error],
});

sample({
  clock: lessonUpdateRequested,
  source: { pendingReceipt: $pendingReceipt, loading: lessonModel.$lessonApiIsLoading },
  filter: ({ pendingReceipt, loading }) => pendingReceipt === null && !loading,
  fn: (_, { editingLesson, formData }) => ({
    id: editingLesson.id,
    data: prepareSubmitData(formData, {
      lesson: editingLesson,
      managedPayment: hasLinkedPayment(editingLesson),
    }),
  }),
  target: lessonModel.updateLesson,
});

const receiptSaveRequested = sample({
  clock: lessonUpdateRequested,
  source: {
    pendingReceipt: $pendingReceipt,
    loading: saveLessonWithReceiptFx.pending,
    previous: $attempt,
  },
  fn: ({ pendingReceipt, loading, previous }, { editingLesson, formData }) =>
    !loading &&
    pendingReceipt !== null &&
    canStageLessonReceipt(editingLesson, formData) &&
    pendingReceipt.studentId === (formData.withoutStudent ? null : formData.studentId)
      ? { pendingReceipt, previous, editingLesson, formData }
      : undefined,
}).filterMap((request) => request);
const preparedSave = receiptSaveRequested.map(
  ({ pendingReceipt, previous, editingLesson, formData }) =>
    prepareEditorReceiptSave(pendingReceipt, previous, editingLesson, formData)
);

sample({ clock: preparedSave, fn: ({ attempt }) => attempt, target: $attempt });
sample({ clock: preparedSave, fn: ({ input }) => input, target: saveLessonWithReceiptFx });

sample({
  clock: [saveLessonWithReceiptFx, acceptedReceipt],
  fn: () => null,
  target: $error,
});
const activeSaveFailure = sample({
  clock: saveLessonWithReceiptFx.fail,
  source: lessonsEditDialogModel.$editingLesson,
  filter: (editing, { params }) => editing?.id === params.lesson.id,
  fn: (_, result) => result,
});
sample({
  clock: activeSaveFailure,
  fn: ({ error }) =>
    isPaymentReceiptConflict(error)
      ? "Данные уроков изменились. Добавьте уроки заново и проверьте распределение."
      : extractAxiosError(error, "Не удалось обновить урок и записать поступление"),
  target: $error,
});
sample({
  clock: activeSaveFailure,
  filter: ({ error }) => isPaymentReceiptConflict(error),
  fn: ({ params }) => params.lesson.id,
  target: paymentReceiptsModel.receiptLessonRefreshRequested,
});

sample({
  clock: saveLessonWithReceiptFx.doneData,
  fn: ({ paymentReceipt }) => paymentReceipt,
  target: paymentReceiptsModel.receiptMutationSucceeded,
});
sample({
  clock: saveLessonWithReceiptFx.doneData,
  source: lessonsEditDialogModel.$editingLesson,
  filter: (editing, { lesson }) => editing?.id === lesson.id,
  target: lessonsEditDialogModel.dialogClosed,
});
