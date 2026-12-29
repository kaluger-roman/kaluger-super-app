import { createEffect, createEvent, sample, createStore } from "effector";

import { canApplyLessonUpdate, lessonModel } from "@entities";
import { lessonsApi } from "@shared";
import type { Lesson } from "@shared";
import { lessonDeleteDialogModel, rescheduleDialogModel } from "@shared/ui";

import * as lessonsConfirmDialogModel from "./lessonsConfirmDialog.model";
import * as lessonsDeleteDialogModel from "./lessonsDeleteDialog.model";
import * as lessonsEditDialogModel from "./lessonsEditDialog.model";
import * as lessonsViewDialogModel from "./lessonsViewDialog.model";
import * as lessonTaxSyncModel from "./lessonTaxSync.model";
import * as paymentReceiptsModel from "./paymentReceipts.model";

export const $isLoading = createStore<boolean>(false);
export const $isRescheduling = createStore<boolean>(false);

// Events
export const lessonRestoreRequested = createEvent<Lesson>();
export const lessonRescheduleRequested = createEvent<{
  lesson: Lesson;
  newStartTime: Date;
  newEndTime: Date;
}>();
export const lessonRescheduleRequestedFromDialog = createEvent<{
  newStartTime: Date;
  newEndTime: Date;
}>();
export const lessonDeleteRequested = createEvent<{
  lesson: Lesson;
  deleteAllFuture?: boolean;
}>();
export const lessonDeleteRequestedFromDialog = createEvent<{
  deleteAllFuture?: boolean;
}>();
export const lessonPaymentChanged = createEvent<{
  lessonId: string;
  isPaid: boolean;
  paymentDate?: string;
  receivedAmount?: number;
  expectedPaymentUpdatedAt: string;
}>();
export const lessonHomeworkSentChanged = createEvent<{
  lessonId: string;
  isSent: boolean;
}>();
export const lessonTaxExemptChanged = createEvent<{
  lessonId: string;
  isTaxExempt: boolean;
}>();

// Restore lesson with confirmation
sample({
  clock: lessonRestoreRequested,
  fn: (lesson) => ({
    open: true,
    title: "Восстановить урок",
    message: "Вы уверены, что хотите восстановить этот урок?",
    action: () => {
      lessonModel.updateLesson({
        id: lesson.id,
        data: { status: "SCHEDULED" },
      });
    },
    severity: "info" as const,
  }),
  target: lessonsConfirmDialogModel.confirmDialogOpened,
});

// Reschedule lesson - directly update
sample({
  clock: lessonRescheduleRequested,
  fn: ({ lesson, newStartTime, newEndTime }) => ({
    id: lesson.id,
    data: {
      startTime: newStartTime.toISOString(),
      endTime: newEndTime.toISOString(),
      status: "RESCHEDULED" as const,
    },
  }),
  target: lessonModel.updateLesson,
});

// Reschedule from dialog
sample({
  clock: lessonRescheduleRequestedFromDialog,
  source: { lesson: rescheduleDialogModel.$lesson },
  filter: ({ lesson }) => Boolean(lesson),
  fn: ({ lesson }, { newStartTime, newEndTime }) => ({
    lesson: lesson as Lesson,
    newStartTime,
    newEndTime,
  }),
  target: lessonRescheduleRequested,
});

sample({
  clock: lessonRescheduleRequested,
  fn: () => true,
  target: $isRescheduling,
});

// Delete lesson - directly remove
sample({
  clock: lessonDeleteRequested,
  fn: ({ lesson, deleteAllFuture }) => ({
    id: lesson.id,
    deleteAllFuture,
  }),
  target: lessonModel.removeLesson,
});

// Delete from dialog
sample({
  clock: lessonDeleteRequestedFromDialog,
  source: { lesson: lessonDeleteDialogModel.$lesson },
  filter: ({ lesson }) => Boolean(lesson),
  fn: ({ lesson }, { deleteAllFuture }) => ({
    lesson: lesson as Lesson,
    deleteAllFuture,
  }),
  target: lessonDeleteRequested,
});

// Update payment status - directly update
sample({
  clock: lessonPaymentChanged,
  fn: ({ lessonId, isPaid, paymentDate, receivedAmount, expectedPaymentUpdatedAt }) => ({
    id: lessonId,
    data: {
      isPaid,
      paymentDate: paymentDate ? new Date(paymentDate).toISOString() : undefined,
      ...(isPaid && receivedAmount !== undefined ? { receivedAmount } : {}),
      expectedPaymentUpdatedAt,
    },
  }),
  target: lessonModel.updateLesson,
});

// Update homework sent status - directly update
sample({
  clock: lessonHomeworkSentChanged,
  fn: ({ lessonId, isSent }) => ({
    id: lessonId,
    data: { isHomeworkSentByTeacher: isSent },
  }),
  target: lessonModel.updateLesson,
});

sample({
  clock: lessonTaxExemptChanged,
  fn: ({ lessonId, isTaxExempt }) => ({
    id: lessonId,
    data: { taxChoice: isTaxExempt ? "withoutTax" : "withTax" } as const,
  }),
  target: lessonModel.updateLesson,
});

// Connect view dialog restore action
sample({
  clock: lessonsViewDialogModel.restoreFromViewRequested,
  source: lessonsViewDialogModel.$viewingLesson,
  filter: Boolean,
  target: lessonRestoreRequested,
});

sample({
  clock: lessonModel.updateLessonFx.doneData,
  target: lessonsDeleteDialogModel.rescheduleDialogClosed,
});

sample({
  clock: lessonModel.updateLessonFx.finally,
  fn: () => false,
  target: $isRescheduling,
});

sample({
  clock: lessonModel.removeLessonFx.doneData,
  target: lessonsDeleteDialogModel.deleteDialogClosed,
});

sample({
  clock: lessonModel.removeLessonFx.pending,
  target: lessonDeleteDialogModel.$isLoading,
});

export const refreshPaidLessonFx = createEffect((id: string) => lessonsApi.getById(id));

const affectedOpenLessons = sample({
  clock: [
    paymentReceiptsModel.receiptDataRefreshRequested,
    lessonTaxSyncModel.lessonsAffectedByTaxRule,
  ],
  source: {
    editing: lessonsEditDialogModel.$editingLesson,
    viewing: lessonsViewDialogModel.$viewingLesson,
  },
  fn: ({ editing, viewing }, { affectedLessonIds }) => ({
    editingId: editing && affectedLessonIds.includes(editing.id) ? editing.id : undefined,
    viewingId:
      viewing && viewing.id !== editing?.id && affectedLessonIds.includes(viewing.id)
        ? viewing.id
        : undefined,
  }),
});
sample({
  clock: affectedOpenLessons.filterMap(({ editingId }) => editingId),
  target: refreshPaidLessonFx,
});
sample({
  clock: affectedOpenLessons.filterMap(({ viewingId }) => viewingId),
  target: refreshPaidLessonFx,
});
sample({ clock: paymentReceiptsModel.receiptLessonRefreshRequested, target: refreshPaidLessonFx });
sample({
  clock: refreshPaidLessonFx.doneData,
  target: paymentReceiptsModel.receiptLessonRefreshed,
});
sample({
  clock: refreshPaidLessonFx.doneData,
  source: lessonsViewDialogModel.$viewingLesson,
  filter: (viewing, updated) => canApplyLessonUpdate(viewing, updated),
  fn: (_, updated) => updated,
  target: lessonsViewDialogModel.$viewingLesson,
});
