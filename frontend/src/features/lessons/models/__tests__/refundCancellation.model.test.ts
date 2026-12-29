import { allSettled, fork, scopeBind } from "effector";
import { describe, expect, it, vi } from "vitest";

import { lessonModel, userModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import type { LessonCancellationInfo, RefundCancellationInfo } from "@shared";

import { paidLesson } from "./refundFixtures";
import * as cancellation from "../lessonCancellation.model";
import { $confirmDialog } from "../lessonsConfirmDialog.model";
import * as otherDialogs from "../lessonsDeleteDialog.model";
import * as edit from "../lessonsEditDialog.model";
import * as view from "../lessonsViewDialog.model";

const lesson = { ...paidLesson, refundedAmount: 300, paymentReceiptId: "group" };
const info: RefundCancellationInfo = {
  kind: "refund",
  revision: "v1",
  receivedAmount: 1000,
  refundedAmount: 300,
  remainingAmount: 700,
  nextLesson: {
    nextLessonId: "b",
    nextLessonStartTime: "2025-11-27T15:00:00",
    nextLessonStudentName: "Аня",
  },
};

describe("Отмена урока после возврата", () => {
  it("предупреждает о переносе оплаты из другого сеанса при устаревшем статусе оплаты", async () => {
    const actual: LessonCancellationInfo = {
      nextLessonId: "b",
      nextLessonStartTime: "2025-11-27T15:00:00",
      nextLessonStudentName: "Аня",
      transferAmount: 1000,
      transferDate: "2025-11-25",
    };
    const check = vi.fn().mockResolvedValue(actual);
    const scope = fork({ handlers: [[cancellation.getCancellationInfoFx, check]] });
    await allSettled(cancellation.lessonCancelRequested, {
      scope,
      params: { ...paidLesson, isPaid: false },
    });
    expect(check).toHaveBeenCalledTimes(1);
    expect(scope.getState($confirmDialog).message).toContain("1000 ₽");
    expect(scope.getState($confirmDialog).message).toContain("Аня");
  });

  it.each([null, info])(
    "не открывает подтверждение предыдущего урока после его закрытия, предложение %s",
    async (proposal) => {
      let finish!: (value: LessonCancellationInfo) => void;
      const slow = new Promise<LessonCancellationInfo>((resolve) => {
        finish = resolve;
      });
      const check = vi.fn().mockReturnValue(slow);
      const save = vi.fn().mockResolvedValue({ ...lesson, status: "CANCELLED" });
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [cancellation.getCancellationInfoFx, check],
          [lessonModel.updateLessonFx, save],
        ],
      });
      await allSettled(view.viewDialogOpened, { scope, params: lesson });
      const waiting = allSettled(view.openCancelConfirmForLesson, { scope, params: lesson });
      expect(check).toHaveBeenCalledTimes(1);
      scopeBind(view.viewDialogClosed, { scope })();
      scopeBind(view.viewDialogOpened, { scope })({ ...lesson, id: "b" });
      finish(proposal);
      await waiting;
      expect(scope.getState($confirmDialog).open).toBe(false);
      expect(scope.getState(cancellation.$refundInfo)).toBeNull();
      expect(scope.getState(cancellation.$cancellingLesson)).toBeNull();
      await allSettled(cancellation.lessonCancellationConfirmed, { scope });
      expect(save).not.toHaveBeenCalled();
    }
  );

  it.each([
    { action: "delete", proposal: null },
    { action: "delete", proposal: info },
    { action: "reschedule", proposal: null },
    { action: "reschedule", proposal: info },
  ] as const)(
    "не открывает запоздалую отмену после действия $action",
    async ({ action, proposal }) => {
      let finish!: (value: LessonCancellationInfo) => void;
      const slow = new Promise<LessonCancellationInfo>((resolve) => {
        finish = resolve;
      });
      const save = vi.fn();
      const scope = fork({
        handlers: [
          [cancellation.getCancellationInfoFx, () => slow],
          [lessonModel.updateLessonFx, save],
        ],
      });
      await allSettled(view.viewDialogOpened, { scope, params: lesson });
      const waiting = allSettled(view.openCancelConfirmForLesson, { scope, params: lesson });
      if (action === "delete") scopeBind(view.openDeleteConfirmForLesson, { scope })(lesson);
      else scopeBind(otherDialogs.rescheduleDialogOpened, { scope })(lesson);
      finish(proposal);
      await waiting;
      expect(scope.getState(cancellation.$refundInfo)).toBeNull();
      expect(scope.getState(cancellation.$cancellingLesson)).toBeNull();
      expect(scope.getState($confirmDialog)).toMatchObject(
        action === "delete" ? { open: true, title: "Удалить урок" } : { open: false }
      );
      expect(scope.getState(otherDialogs.$isRescheduleDialogOpen)).toBe(action === "reschedule");
      await allSettled(cancellation.lessonCancellationConfirmed, { scope });
      expect(save).not.toHaveBeenCalled();
    }
  );

  it("не открывает подтверждение после закрытия редактора во время запроса", async () => {
    let finish!: (value: LessonCancellationInfo) => void;
    const slow = new Promise<LessonCancellationInfo>((resolve) => {
      finish = resolve;
    });
    const scope = fork({ handlers: [[cancellation.getCancellationInfoFx, () => slow]] });
    await allSettled(edit.dialogOpened, { scope, params: lesson });
    const waiting = allSettled(cancellation.dialogCancellationRequested, {
      scope,
      params: { lesson, origin: "edit" },
    });
    scopeBind(edit.dialogClosed, { scope })();
    finish(info);
    await waiting;
    expect(scope.getState(cancellation.$refundInfo)).toBeNull();
    expect(scope.getState(cancellation.$cancellingLesson)).toBeNull();
    expect(scope.getState($confirmDialog).open).toBe(false);
  });

  it("после конфликта обновляет уже отменённый урок и завершает подтверждение", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce(info)
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: "Урок уже отменён" } },
      });
    const save = vi.fn().mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { error: "Урок уже отменён" } },
    });
    const updated = {
      ...lesson,
      status: "CANCELLED" as const,
      isPaid: false,
      refundedAmount: 0,
      paymentReceiptId: null,
      updatedAt: "2025-11-26T11:00:00.000Z",
    };
    const reload = vi.fn().mockResolvedValue(updated);
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [cancellation.getCancellationInfoFx, check],
        [lessonModel.updateLessonFx, save],
        [lessonModel.syncLessonFx, reload],
      ],
    });
    await allSettled(view.viewDialogOpened, { scope, params: lesson });
    await allSettled(view.openCancelConfirmForLesson, { scope, params: lesson });
    await allSettled(cancellation.choiceChanged, { scope, params: "transfer" });
    await allSettled(cancellation.lessonCancellationConfirmed, { scope });
    expect(save).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledWith(lesson.id);
    expect(scope.getState(view.$viewingLesson)).toEqual(updated);
    expect(scope.getState($confirmDialog).open).toBe(false);
    expect(scope.getState(cancellation.$cancellingLesson)).toBeNull();
  });

  it.each(["Список", "Просмотр", "Редактирование"])(
    "%s требует явный выбор и передаёт версию предложения",
    async (entry) => {
      const save = vi.fn().mockResolvedValue({ ...lesson, status: "CANCELLED" });
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [cancellation.getCancellationInfoFx, () => info],
          [lessonModel.updateLessonFx, save],
        ],
      });
      if (entry === "Редактирование")
        await allSettled(edit.dialogOpened, { scope, params: lesson });
      if (entry === "Редактирование") {
        await allSettled(cancellation.dialogCancellationRequested, {
          scope,
          params: { lesson, origin: "edit" },
        });
      } else {
        const start =
          entry === "Просмотр"
            ? view.openCancelConfirmForLesson
            : cancellation.lessonCancelRequested;
        await allSettled(start, { scope, params: lesson });
      }
      expect(scope.getState(cancellation.$refundInfo)).toEqual(info);
      await allSettled(cancellation.lessonCancellationConfirmed, { scope });
      expect(save).not.toHaveBeenCalled();
      await allSettled(cancellation.choiceChanged, { scope, params: "transfer" });
      await allSettled(cancellation.lessonCancellationConfirmed, { scope });
      expect(save).toHaveBeenCalledWith({
        id: "a",
        data: {
          status: "CANCELLED",
          refundCancellation: { choice: "transfer", expectedRevision: "v1" },
        },
      });
      expect(scope.getState(cancellation.$refundInfo)).toBeNull();
      expect(scope.getState(edit.$isDialogOpen)).toBe(false);
    }
  );
  it("после конфликта не переносит без нового подтверждения и позволяет только оставить, если получателя уже нет", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce(info)
      .mockResolvedValueOnce({ ...info, nextLesson: null, revision: "v2" });
    const save = vi
      .fn()
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: "Получатель изменился" } },
      })
      .mockResolvedValueOnce({ ...lesson, status: "CANCELLED" });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [cancellation.getCancellationInfoFx, check],
        [lessonModel.updateLessonFx, save],
      ],
    });
    await allSettled(cancellation.lessonCancelRequested, { scope, params: lesson });
    await allSettled(cancellation.choiceChanged, { scope, params: "transfer" });
    await allSettled(cancellation.lessonCancellationConfirmed, { scope });
    expect(check).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(scope.getState(cancellation.$refundInfo)?.nextLesson).toBeNull();
    expect(scope.getState(cancellation.$choice)).not.toBe("transfer");
    await allSettled(cancellation.lessonCancellationConfirmed, { scope });
    expect(save).toHaveBeenLastCalledWith({
      id: "a",
      data: { status: "CANCELLED", refundCancellation: { choice: "stay", expectedRevision: "v2" } },
    });
  });
  it("сбрасывает выбор и игнорирует запоздавший ответ после выхода", async () => {
    const scope = fork({ handlers: [[cancellation.getCancellationInfoFx, async () => info]] });
    scopeBind(cancellation.lessonCancelRequested, { scope })(lesson);
    await allSettled(userModel.tutorSessionCleared, { scope });
    expect(scope.getState(cancellation.$cancellingLesson)).toBeNull();
    expect(scope.getState(cancellation.$refundInfo)).toBeNull();
  });

  it("игнорирует более ранний ответ о том же уроке и при полном возврате оставляет оплату", async () => {
    let complete: (value: RefundCancellationInfo) => void = () => undefined;
    const slow = new Promise<RefundCancellationInfo>((resolve) => {
      complete = resolve;
    });
    const full = {
      ...info,
      revision: "v3",
      refundedAmount: 1000,
      remainingAmount: 0,
      nextLesson: null,
    };
    const check = vi.fn().mockReturnValueOnce(slow).mockResolvedValueOnce(full);
    const save = vi.fn().mockResolvedValue({ ...lesson, status: "CANCELLED" });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [cancellation.getCancellationInfoFx, check],
        [lessonModel.updateLessonFx, save],
      ],
    });
    const start = scopeBind(cancellation.lessonCancelRequested, { scope });
    start(lesson);
    start(lesson);
    await vi.waitFor(() => expect(scope.getState(cancellation.$refundInfo)).toEqual(full));
    complete(info);
    await allSettled(scope);
    expect(scope.getState(cancellation.$refundInfo)).toEqual(full);
    await allSettled(cancellation.lessonCancellationConfirmed, { scope });
    expect(save).toHaveBeenCalledWith({
      id: "a",
      data: { status: "CANCELLED", refundCancellation: { choice: "stay", expectedRevision: "v3" } },
    });
  });
});
