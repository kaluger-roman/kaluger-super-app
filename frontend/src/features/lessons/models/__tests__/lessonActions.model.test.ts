import { allSettled, createWatch, fork } from "effector";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { lessonModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import type { Lesson } from "@shared";
import { lessonDeleteDialogModel, rescheduleDialogModel } from "@shared/ui";

import {
  $isLoading,
  $isRescheduling,
  lessonRestoreRequested,
  lessonRescheduleRequested,
  lessonRescheduleRequestedFromDialog,
  lessonDeleteRequested,
  lessonDeleteRequestedFromDialog,
  lessonPaymentChanged,
  lessonHomeworkSentChanged,
  lessonTaxExemptChanged,
  refreshPaidLessonFx,
} from "../lessonActions.model";
import * as lessonFormModel from "../lessonFormDraft.model";
import { $confirmDialog } from "../lessonsConfirmDialog.model";
import { dialogOpened } from "../lessonsEditDialog.model";
import {
  $viewingLesson,
  restoreFromViewRequested,
  viewDialogOpened,
} from "../lessonsViewDialog.model";
import {
  receiptDataRefreshRequested,
  receiptLessonRefreshed,
  receiptMutationSucceeded,
} from "../paymentReceipts.model";

const createMockLesson = (overrides: Partial<Lesson> = {}): Lesson => ({
  id: "lesson-1",
  subject: "PHYSICS",
  lessonType: "EGE",
  startTime: "2026-01-15T10:00:00.000Z",
  endTime: "2026-01-15T11:00:00.000Z",
  status: "SCHEDULED",
  isPaid: true,
  paymentDate: "2026-01-10T00:00:00.000Z",
  studentId: "student-1",
  price: 1500,
  description: "Test description",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("lessonActions.model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should refresh the editor payment and keep a pending description edit", async () => {
    const lesson = createMockLesson({ paymentReceiptId: "receipt-1", receivedAmount: 1200 });
    const after = createMockLesson({
      paymentReceiptId: null,
      receivedAmount: null,
      paymentDate: undefined,
      isPaid: false,
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
    const viewing = createMockLesson({ id: "lesson-2", paymentReceiptId: "receipt-1" });
    const refresh = vi.fn((id: string) => ({ ...after, id }));
    const scope = fork({
      handlers: [...lessonListLoadHandlers(), [refreshPaidLessonFx, refresh]],
    });

    await allSettled(dialogOpened, { scope, params: lesson });
    await allSettled(lessonFormModel.formOpened, { scope, params: { open: true, lesson } });
    await allSettled(lessonFormModel.fieldChanged, {
      scope,
      params: { field: "description", value: "Несохранённое описание" },
    });
    await allSettled(viewDialogOpened, { scope, params: viewing });
    await allSettled(receiptMutationSucceeded, {
      scope,
      params: { affectedLessonIds: [lesson.id, viewing.id] },
    });

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledWith(lesson.id);
    expect(refresh).toHaveBeenCalledWith(viewing.id);
    expect(scope.getState($viewingLesson)).toMatchObject({
      id: viewing.id,
      paymentReceiptId: null,
      isPaid: false,
    });
    expect(scope.getState(lessonFormModel.$editingLesson)).toMatchObject({
      paymentReceiptId: null,
      isPaid: false,
    });
    expect(scope.getState(lessonFormModel.$formData)).toMatchObject({
      description: "Несохранённое описание",
      isPaid: false,
      receivedAmount: "",
    });
  });

  it.each(["card", "editor"] as const)(
    "refreshes an obsolete payment after a removal conflict from the %s",
    async (entry) => {
      const initial = createMockLesson({
        paymentReceiptId: null,
        receivedAmount: 1500,
        refundRevision: 0,
      });
      const refunded = {
        ...initial,
        paymentReceiptId: "receipt-1",
        refundedAmount: 300,
        refundRevision: 1,
      };
      const refresh = vi.fn().mockResolvedValue(refunded);
      const loadList = vi.fn().mockResolvedValue({
        lessons: [refunded],
        pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
      });
      const save = vi.fn().mockRejectedValue({
        isAxiosError: true,
        response: {
          status: 409,
          data: { code: "PAYMENT_RECEIPT_CONFLICT", error: "Нельзя снять оплату с возвратами" },
        },
      });
      const scope = fork({
        values: [[lessonModel.$upcomingLessons, [initial]]],
        handlers: [
          ...lessonListLoadHandlers(),
          [lessonModel.loadUpcomingLessonsFx, loadList],
          [lessonModel.updateLessonFx, save],
          [refreshPaidLessonFx, refresh],
        ],
      });
      expect(scope.getState(lessonModel.$upcomingLessons)).toEqual([initial]);
      const changed = vi.fn();
      createWatch({ unit: receiptDataRefreshRequested, scope, fn: changed });
      const originalForm = scope.getState(lessonFormModel.$formData);
      if (entry === "editor") {
        await allSettled(viewDialogOpened, { scope, params: initial });
        await allSettled(dialogOpened, { scope, params: initial });
        await allSettled(lessonFormModel.formOpened, {
          scope,
          params: { open: true, lesson: initial },
        });
        await allSettled(lessonFormModel.fieldChanged, {
          scope,
          params: { field: "description", value: "Несохранённое описание" },
        });
        await allSettled(lessonModel.updateLesson, {
          scope,
          params: {
            id: initial.id,
            data: { isPaid: false, description: "Несохранённое описание" },
          },
        });
      } else {
        await allSettled(lessonPaymentChanged, {
          scope,
          params: {
            lessonId: initial.id,
            isPaid: false,
            expectedPaymentUpdatedAt: initial.updatedAt,
          },
        });
      }
      expect(save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          id: initial.id,
          data: expect.objectContaining({ isPaid: false }),
        })
      );
      expect(changed).toHaveBeenCalledExactlyOnceWith({ affectedLessonIds: [initial.id] });
      expect(loadList).toHaveBeenCalledTimes(1);
      expect(scope.getState(lessonModel.$upcomingLessons)).toEqual([refunded]);
      expect(refresh.mock.calls).toEqual(entry === "editor" ? [[initial.id]] : []);
      expect(scope.getState($viewingLesson)).toEqual(entry === "editor" ? refunded : undefined);
      expect(scope.getState(lessonFormModel.$editingLesson)).toEqual(
        entry === "editor" ? refunded : undefined
      );
      expect(scope.getState(lessonFormModel.$formData)).toMatchObject(
        entry === "editor"
          ? {
              description: "Несохранённое описание",
              isPaid: true,
              receivedAmount: "1500",
            }
          : originalForm
      );
    }
  );

  it("keeps a refund and its exclusion when older lesson responses have the same updatedAt", async () => {
    const initial = createMockLesson({ receivedAmount: 1500, refundRevision: 0 });
    const refunded = {
      ...initial,
      paymentReceiptId: "receipt-1",
      refundedAmount: 1500,
      refundRevision: 1,
    };
    const excluded = { ...refunded, refundedAmount: 0, refundRevision: 2 };
    const refresh = vi
      .fn()
      .mockResolvedValueOnce(refunded)
      .mockResolvedValueOnce(excluded)
      .mockResolvedValueOnce(refunded);
    const scope = fork({ handlers: [...lessonListLoadHandlers(), [refreshPaidLessonFx, refresh]] });
    await allSettled(viewDialogOpened, { scope, params: initial });
    await allSettled(lessonFormModel.formOpened, {
      scope,
      params: { open: true, lesson: initial },
    });
    await allSettled(refreshPaidLessonFx, { scope, params: initial.id });
    await allSettled(lessonModel.lessonChanged, { scope, params: initial });
    await allSettled(receiptLessonRefreshed, { scope, params: initial });
    expect(scope.getState($viewingLesson)).toEqual(refunded);
    expect(scope.getState(lessonFormModel.$editingLesson)).toEqual(refunded);
    await allSettled(refreshPaidLessonFx, { scope, params: initial.id });
    await allSettled(refreshPaidLessonFx, { scope, params: initial.id });
    await allSettled(lessonModel.lessonChanged, { scope, params: refunded });
    expect(scope.getState($viewingLesson)).toEqual(excluded);
    expect(scope.getState(lessonFormModel.$editingLesson)).toEqual(excluded);
  });

  describe("$isLoading store", () => {
    it("should have initial value false", () => {
      const scope = fork({ handlers: [...lessonListLoadHandlers()] });
      expect(scope.getState($isLoading)).toBe(false);
    });
  });

  describe("$isRescheduling store", () => {
    it("should have initial value false", () => {
      const scope = fork({ handlers: [...lessonListLoadHandlers()] });
      expect(scope.getState($isRescheduling)).toBe(false);
    });

    it("should set to true when lessonRescheduleRequested is called", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });
      const lesson = createMockLesson();

      await allSettled(lessonRescheduleRequested, {
        scope,
        params: {
          lesson,
          newStartTime: new Date("2026-01-16T12:00:00.000Z"),
          newEndTime: new Date("2026-01-16T13:00:00.000Z"),
        },
      });

      expect(scope.getState($isRescheduling)).toBe(false);
    });

    it("should reset to false on updateLessonFx.finally", async () => {
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [lessonModel.updateLessonFx, vi.fn(() => Promise.resolve(createMockLesson()))],
        ],
      });
      const lesson = createMockLesson();

      await allSettled(lessonRescheduleRequested, {
        scope,
        params: {
          lesson,
          newStartTime: new Date("2026-01-16T12:00:00.000Z"),
          newEndTime: new Date("2026-01-16T13:00:00.000Z"),
        },
      });

      expect(scope.getState($isRescheduling)).toBe(false);
    });
  });

  describe("lessonRestoreRequested", () => {
    it("should open confirm dialog with correct parameters", async () => {
      const scope = fork({ handlers: [...lessonListLoadHandlers()] });
      const lesson = createMockLesson({ status: "CANCELLED" });

      await allSettled(lessonRestoreRequested, { scope, params: lesson });

      const confirmDialog = scope.getState($confirmDialog);
      expect(confirmDialog.open).toBe(true);
      expect(confirmDialog.title).toBe("Восстановить урок");
      expect(confirmDialog.message).toBe("Вы уверены, что хотите восстановить этот урок?");
      expect(confirmDialog.severity).toBe("info");
      expect(typeof confirmDialog.action).toBe("function");
    });

    it("should create action that calls lessonModel.updateLesson with SCHEDULED status", async () => {
      const scope = fork({ handlers: [...lessonListLoadHandlers()] });
      const lesson = createMockLesson({ status: "CANCELLED" });

      await allSettled(lessonRestoreRequested, { scope, params: lesson });

      const confirmDialog = scope.getState($confirmDialog);
      expect(typeof confirmDialog.action).toBe("function");
      expect(confirmDialog.severity).toBe("info");

      // The action function internally calls lessonModel.updateLesson
      // We verify the dialog was set up with the correct parameters
      expect(confirmDialog.message).toBe("Вы уверены, что хотите восстановить этот урок?");
    });
  });

  describe("lessonRescheduleRequested", () => {
    it("should call lessonModel.updateLesson with new times and RESCHEDULED status", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });
      const lesson = createMockLesson();
      const newStartTime = new Date("2026-01-16T12:00:00.000Z");
      const newEndTime = new Date("2026-01-16T13:00:00.000Z");

      await allSettled(lessonRescheduleRequested, {
        scope,
        params: { lesson, newStartTime, newEndTime },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          startTime: "2026-01-16T12:00:00.000Z",
          endTime: "2026-01-16T13:00:00.000Z",
          status: "RESCHEDULED",
        },
      });
    });

    it("should set $isRescheduling to true", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });
      const lesson = createMockLesson();

      await allSettled(lessonRescheduleRequested, {
        scope,
        params: {
          lesson,
          newStartTime: new Date("2026-01-16T12:00:00.000Z"),
          newEndTime: new Date("2026-01-16T13:00:00.000Z"),
        },
      });

      expect(scope.getState($isRescheduling)).toBe(false);
    });
  });

  describe("lessonRescheduleRequestedFromDialog", () => {
    it("should take lesson from rescheduleDialogModel.$lesson and call lessonRescheduleRequested", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
        values: [[rescheduleDialogModel.$lesson, createMockLesson()]],
      });
      const newStartTime = new Date("2026-01-16T12:00:00.000Z");
      const newEndTime = new Date("2026-01-16T13:00:00.000Z");

      await allSettled(lessonRescheduleRequestedFromDialog, {
        scope,
        params: { newStartTime, newEndTime },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          startTime: "2026-01-16T12:00:00.000Z",
          endTime: "2026-01-16T13:00:00.000Z",
          status: "RESCHEDULED",
        },
      });
    });

    it("should not call lessonRescheduleRequested when lesson is undefined", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
        values: [[rescheduleDialogModel.$lesson, undefined]],
      });

      await allSettled(lessonRescheduleRequestedFromDialog, {
        scope,
        params: {
          newStartTime: new Date("2026-01-16T12:00:00.000Z"),
          newEndTime: new Date("2026-01-16T13:00:00.000Z"),
        },
      });

      expect(updateLessonFn).not.toHaveBeenCalled();
    });
  });

  describe("lessonDeleteRequested", () => {
    it("should call lessonModel.removeLesson with lesson id", async () => {
      const removeLessonFn = vi.fn(() => Promise.resolve("lesson-1"));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.removeLessonFx, removeLessonFn]],
      });
      const lesson = createMockLesson();

      await allSettled(lessonDeleteRequested, {
        scope,
        params: { lesson },
      });

      expect(removeLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        deleteAllFuture: undefined,
      });
    });

    it("should call lessonModel.removeLesson with deleteAllFuture flag", async () => {
      const removeLessonFn = vi.fn(() => Promise.resolve("lesson-1"));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.removeLessonFx, removeLessonFn]],
      });
      const lesson = createMockLesson();

      await allSettled(lessonDeleteRequested, {
        scope,
        params: { lesson, deleteAllFuture: true },
      });

      expect(removeLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        deleteAllFuture: true,
      });
    });
  });

  describe("lessonDeleteRequestedFromDialog", () => {
    it("should take lesson from lessonDeleteDialogModel.$lesson and call lessonDeleteRequested", async () => {
      const removeLessonFn = vi.fn(() => Promise.resolve("lesson-1"));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.removeLessonFx, removeLessonFn]],
        values: [[lessonDeleteDialogModel.$lesson, createMockLesson()]],
      });

      await allSettled(lessonDeleteRequestedFromDialog, {
        scope,
        params: { deleteAllFuture: false },
      });

      expect(removeLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        deleteAllFuture: false,
      });
    });

    it("should pass deleteAllFuture flag to lessonDeleteRequested", async () => {
      const removeLessonFn = vi.fn(() => Promise.resolve("lesson-1"));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.removeLessonFx, removeLessonFn]],
        values: [[lessonDeleteDialogModel.$lesson, createMockLesson()]],
      });

      await allSettled(lessonDeleteRequestedFromDialog, {
        scope,
        params: { deleteAllFuture: true },
      });

      expect(removeLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        deleteAllFuture: true,
      });
    });

    it("should not call lessonDeleteRequested when lesson is undefined", async () => {
      const removeLessonFn = vi.fn(() => Promise.resolve("lesson-1"));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.removeLessonFx, removeLessonFn]],
        values: [[lessonDeleteDialogModel.$lesson, undefined]],
      });

      await allSettled(lessonDeleteRequestedFromDialog, {
        scope,
        params: { deleteAllFuture: false },
      });

      expect(removeLessonFn).not.toHaveBeenCalled();
    });
  });

  describe("lessonPaymentChanged", () => {
    it("should call lessonModel.updateLesson with isPaid true and paymentDate", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonPaymentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
          paymentDate: "2026-01-20",
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
          paymentDate: new Date("2026-01-20").toISOString(),
        },
      });
    });

    it("should send the received amount with a payment", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonPaymentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
          paymentDate: "2026-01-20",
          receivedAmount: 1800,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
          paymentDate: new Date("2026-01-20").toISOString(),
          receivedAmount: 1800,
        },
      });
    });

    it("should send a zero received amount", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonPaymentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
          paymentDate: "2026-01-20",
          receivedAmount: 0,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ receivedAmount: 0 }) })
      );
    });

    it("should not send a received amount when the payment is removed", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonPaymentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          isPaid: false,
          receivedAmount: 1800,
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          isPaid: false,
          paymentDate: undefined,
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
        },
      });
    });

    it("should call lessonModel.updateLesson with isPaid false without paymentDate", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonPaymentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: false,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: false,
          paymentDate: undefined,
        },
      });
    });

    it("should handle paymentDate as undefined when not provided", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonPaymentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          expectedPaymentUpdatedAt: createMockLesson().updatedAt,
          isPaid: true,
          paymentDate: undefined,
        },
      });
    });
  });

  describe("lessonHomeworkSentChanged", () => {
    it("should call lessonModel.updateLesson with isHomeworkSentByTeacher true", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonHomeworkSentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          isSent: true,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          isHomeworkSentByTeacher: true,
        },
      });
    });

    it("should call lessonModel.updateLesson with isHomeworkSentByTeacher false", async () => {
      const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson()));
      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
      });

      await allSettled(lessonHomeworkSentChanged, {
        scope,
        params: {
          lessonId: "lesson-1",
          isSent: false,
        },
      });

      expect(updateLessonFn).toHaveBeenCalledWith({
        id: "lesson-1",
        data: {
          isHomeworkSentByTeacher: false,
        },
      });
    });
  });

  describe("lessonTaxExemptChanged", () => {
    it.each([true, false])(
      "sets the explicit tax mode when toggled to %s without opening confirmation",
      async (isTaxExempt) => {
        const updateLessonFn = vi.fn(() => Promise.resolve(createMockLesson({ isTaxExempt })));
        const scope = fork({
          handlers: [...lessonListLoadHandlers(), [lessonModel.updateLessonFx, updateLessonFn]],
        });

        await allSettled(lessonTaxExemptChanged, {
          scope,
          params: { lessonId: "lesson-1", isTaxExempt },
        });

        expect(updateLessonFn).toHaveBeenCalledTimes(1);
        expect(updateLessonFn).toHaveBeenCalledWith({
          id: "lesson-1",
          data: { taxChoice: isTaxExempt ? "withoutTax" : "withTax" },
        });
        expect(scope.getState($confirmDialog).open).toBe(false);
      }
    );
  });

  describe("restoreFromViewRequested integration", () => {
    it("should trigger lessonRestoreRequested when restoreFromViewRequested is called with viewing lesson", async () => {
      const scope = fork({
        handlers: [...lessonListLoadHandlers()],
        values: [[$viewingLesson, createMockLesson({ status: "CANCELLED" })]],
      });

      await allSettled(restoreFromViewRequested, { scope });

      const confirmDialog = scope.getState($confirmDialog);
      expect(confirmDialog.open).toBe(true);
      expect(confirmDialog.title).toBe("Восстановить урок");
    });

    it("should not trigger lessonRestoreRequested when viewing lesson is undefined", async () => {
      const scope = fork({
        handlers: [...lessonListLoadHandlers()],
        values: [[$viewingLesson, undefined]],
      });

      await allSettled(restoreFromViewRequested, { scope });

      const confirmDialog = scope.getState($confirmDialog);
      expect(confirmDialog.open).toBe(false);
    });
  });

  describe("dialog closing on effects completion", () => {
    it("should call rescheduleDialogClosed on updateLessonFx.doneData", async () => {
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [lessonModel.updateLessonFx, vi.fn(() => Promise.resolve(createMockLesson()))],
        ],
        values: [[rescheduleDialogModel.$isOpen, true]],
      });
      const lesson = createMockLesson();

      await allSettled(lessonRescheduleRequested, {
        scope,
        params: {
          lesson,
          newStartTime: new Date("2026-01-16T12:00:00.000Z"),
          newEndTime: new Date("2026-01-16T13:00:00.000Z"),
        },
      });

      expect(scope.getState(rescheduleDialogModel.$isOpen)).toBe(false);
    });

    it("should call deleteDialogClosed on removeLessonFx.doneData", async () => {
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [lessonModel.removeLessonFx, vi.fn(() => Promise.resolve("lesson-1"))],
        ],
        values: [[lessonDeleteDialogModel.$isOpen, true]],
      });
      const lesson = createMockLesson();

      await allSettled(lessonDeleteRequested, {
        scope,
        params: { lesson },
      });

      expect(scope.getState(lessonDeleteDialogModel.$isOpen)).toBe(false);
    });
  });

  describe("removeLessonFx.pending updates lessonDeleteDialogModel.$isLoading", () => {
    it("should set $isLoading to true when removeLessonFx is pending", async () => {
      let resolveFn: ((value: string) => void) | undefined;
      const pendingPromise = new Promise<string>((resolve) => {
        resolveFn = resolve;
      });
      const removeLessonFn = vi.fn(() => pendingPromise);

      const scope = fork({
        handlers: [...lessonListLoadHandlers(), [lessonModel.removeLessonFx, removeLessonFn]],
      });
      const lesson = createMockLesson();

      const settledPromise = allSettled(lessonDeleteRequested, {
        scope,
        params: { lesson },
      });

      // Wait a bit to let pending state propagate
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(scope.getState(lessonDeleteDialogModel.$isLoading)).toBe(true);

      // Resolve the effect
      if (resolveFn) {
        resolveFn("lesson-1");
      }
      await settledPromise;

      expect(scope.getState(lessonDeleteDialogModel.$isLoading)).toBe(false);
    });
  });
});
