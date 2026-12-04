import { isAxiosError } from "axios";
import { createEffect, createEvent, createStore, sample } from "effector";

import { lessonModel } from "@entities";
import { extractAxiosError, lessonsApi } from "@shared";
import type { CreatePaymentReceiptDto, Lesson, UpdateLessonDto } from "@shared";

import { prepareSubmitData } from "./lessonForm.helpers";
import { rebaseLessonFormData } from "./lessonFormDraft.helpers";
import * as lessonFormDraftModel from "./lessonFormDraft.model";
import * as lessonsEditDialogModel from "./lessonsEditDialog.model";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import type { PaymentAttempt } from "./paymentAttempt.helpers";
import * as paymentReceiptsModel from "./paymentReceipts.model";
import * as paymentWizardSubmitModel from "./paymentWizardSubmit.model";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

const { $editingLesson, $formData, fieldChanged, formOpened } = lessonFormDraftModel;

type SaveLessonWithReceipt = {
  lesson: Lesson;
  data: UpdateLessonDto;
  paymentReceipt: CreatePaymentReceiptDto;
};

export const $pendingReceipt = createStore<CreatePaymentReceiptDto | null>(null);
export const $error = createStore<string | null>(null);
type LessonPaymentAttempt = PaymentAttempt & { sequence: number };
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
  filter: ({ previous }, updated) =>
    previous !== undefined && previous.id === updated.id && previous.updatedAt <= updated.updatedAt,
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
    (lesson.isPaid ||
      lesson.studentId !== pending.studentId ||
      !(Number(lesson.price) > 0) ||
      lesson.status === "CANCELLED"),
  fn: (_, { lesson }) => lesson,
});
sample({ clock: replacedPaymentDraft, fn: () => null, target: [$pendingReceipt, $attempt] });
sample({
  clock: replacedPaymentDraft,
  fn: (lesson) => {
    if (lesson.paymentReceiptId)
      return "Урок уже входит в поступление. Откройте его, чтобы изменить оплату.";
    if (lesson.isPaid) return "Урок уже оплачен. Объединить оплаты можно в истории поступлений.";
    if (!(Number(lesson.price) > 0) || lesson.status === "CANCELLED")
      return "Этот урок больше недоступен для общей оплаты.";
    return "Ученик этого урока изменился. Выберите уроки заново.";
  },
  target: $error,
});

const formPaymentChanged = sample({
  clock: fieldChanged,
  filter: ({ field }) => field === "isPaid",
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

sample({
  clock: paymentWizardSubmitModel.receiptDraftStaged,
  source: {
    lesson: $editingLesson,
    open: lessonsEditDialogModel.$isDialogOpen,
  },
  filter: ({ lesson, open }, { lessonId, paymentReceipt }) =>
    Boolean(open && lesson?.id === lessonId && lesson.studentId === paymentReceipt.studentId),
  fn: (_, { paymentReceipt }) => paymentReceipt,
  target: $pendingReceipt,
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
      managedPayment: Boolean(editingLesson.paymentReceiptId),
    }),
  }),
  target: lessonModel.updateLesson,
});

const preparedSave = sample({
  clock: lessonUpdateRequested,
  source: {
    pendingReceipt: $pendingReceipt,
    loading: saveLessonWithReceiptFx.pending,
    previous: $attempt,
  },
  filter: ({ pendingReceipt, loading }, { formData }) =>
    !loading && pendingReceipt !== null && pendingReceipt.studentId === formData.studentId,
  fn: ({ pendingReceipt, previous }, { editingLesson, formData }) => {
    const data = prepareSubmitData(formData, { lesson: editingLesson, managedPayment: true });
    const { requestId, ...receipt } = pendingReceipt!;
    const sequence = previous ? previous.sequence + 1 : 0;
    const resolved = resolvePaymentAttempt(
      { data, receipt },
      previous,
      sequence === 0 ? requestId : `${requestId}-${sequence}`
    );
    const attempt = previous && resolved === previous ? previous : { ...resolved, sequence };
    return {
      attempt,
      input: {
        lesson: editingLesson,
        data,
        paymentReceipt: { ...receipt, requestId: attempt.requestId },
      },
    };
  },
});

sample({ clock: preparedSave, fn: ({ attempt }) => attempt, target: $attempt });
sample({ clock: preparedSave, fn: ({ input }) => input, target: saveLessonWithReceiptFx });

sample({
  clock: [saveLessonWithReceiptFx, paymentWizardSubmitModel.receiptDraftStaged],
  fn: () => null,
  target: $error,
});
const isPaymentConflict = (error: unknown) =>
  isAxiosError<{ code?: string }>(error) &&
  error.response?.status === 409 &&
  error.response.data?.code === "PAYMENT_RECEIPT_CONFLICT";

const activeSaveFailure = sample({
  clock: saveLessonWithReceiptFx.fail,
  source: lessonsEditDialogModel.$editingLesson,
  filter: (editing, { params }) => editing?.id === params.lesson.id,
  fn: (_, result) => result,
});
sample({
  clock: activeSaveFailure,
  fn: ({ error }) =>
    isPaymentConflict(error)
      ? "Данные уроков изменились. Добавьте уроки заново и проверьте распределение."
      : extractAxiosError(error, "Не удалось обновить урок и записать поступление"),
  target: $error,
});
sample({
  clock: activeSaveFailure,
  filter: ({ error }) => isPaymentConflict(error),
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
