import { allSettled, createWatch, fork, scopeBind } from "effector";
import type { Scope } from "effector";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { userModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import type { Lesson, PaymentReceipt, PaymentReceiptMutationResult } from "@shared";

import { groupPayment, paidLesson, partialPayment } from "./refundFixtures";
import { server } from "../../../../__tests__/mocks/server";
import { refreshPaidLessonFx } from "../lessonActions.model";
import * as view from "../lessonsViewDialog.model";
import { PaymentDialogsGate } from "../paymentDialogsLifecycle.model";
import * as receipts from "../paymentReceipts.model";
import * as refunds from "../paymentRefunds.model";
import * as refundSource from "../paymentRefundSource.model";
import * as details from "../refundDetails.model";
import * as draft from "../refundDraft.model";

const result = { receiptId: "group", affectedLessonIds: ["a", "b"] };
const fromHistory = { payment: groupPayment, location: "history" as const };
const groupLesson = { ...paidLesson, receivedAmount: 1200, paymentReceiptId: "group" };

const setShares = async (scope: Scope, shares: string[]) => {
  for (let index = 0; index < shares.length; index += 1) {
    await allSettled(draft.shareChanged, { scope, params: { index, value: shares[index] } });
  }
};

describe("Запись возврата", () => {
  it("explains that a previously single payment now requires choosing the original receipt", async () => {
    const initial = { ...paidLesson, receivedAmount: 700 };
    let current: Lesson = initial;
    server.use(
      http.get(`*/api/lessons/${initial.id}`, () => HttpResponse.json({ lesson: current }))
    );
    const save = vi.fn().mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { error: "Оплата изменилась" } },
    });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [draft.createRefundFx, save],
        [refreshPaidLessonFx, () => current],
      ],
    });
    await allSettled(refunds.lessonRefundOpened, { scope, params: initial });
    expect(scope.getState(refunds.$source)).toMatchObject({ kind: "single", amount: 700 });
    expect(scope.getState(draft.$draft)).not.toBeNull();

    current = {
      ...initial,
      receivedAmount: 1000,
      updatedAt: "2025-11-25T12:00:00.000Z",
      paymentReceiptId: null,
      paymentAllocations: [
        {
          allocationId: "first-share",
          receiptId: "first-payment",
          amount: 700,
          refundedAmount: 0,
          paymentDate: "2025-11-25T10:00:00.000Z",
          isTaxExempt: true,
          taxIndependent: true,
          isStandalone: true,
          refundRevision: 0,
        },
        {
          allocationId: "second-share",
          receiptId: "second-payment",
          amount: 300,
          refundedAmount: 0,
          paymentDate: "2025-11-25T12:00:00.000Z",
          isTaxExempt: false,
          taxIndependent: true,
          isStandalone: true,
          refundRevision: 0,
        },
      ],
    };
    await allSettled(draft.refundSubmitted, {
      scope,
      params: "stale-refund",
    });
    expect(save).toHaveBeenCalledOnce();
    expect(scope.getState(refunds.$error)).toBe(
      "У урока несколько поступлений. Выберите исходное поступление."
    );
    expect(scope.getState(refunds.$source)).toBeNull();
    expect(scope.getState(draft.$draft)).toBeNull();
  });

  it("игнорирует запоздавшее поступление после закрытия исходного урока", async () => {
    let finish!: (payment: PaymentReceipt) => void;
    const slow = new Promise<PaymentReceipt>((resolve) => {
      finish = resolve;
    });
    const scope = fork({ handlers: [[refundSource.loadRefundSourceFx, () => slow]] });
    await allSettled(view.viewDialogOpened, { scope, params: groupLesson });
    const opening = allSettled(refunds.lessonRefundOpened, { scope, params: groupLesson });
    scopeBind(view.viewDialogClosed, { scope })();
    scopeBind(view.viewDialogOpened, { scope })({ ...groupLesson, id: "b" });
    finish(groupPayment);
    await opening;
    expect(scope.getState(refunds.$target)).toBeNull();
    expect(scope.getState(refunds.$source)).toBeNull();
    expect(scope.getState(draft.$draft)).toBeNull();
  });

  it.each(["history", "receipt"] as const)(
    "закрывает устаревший черновик после удаления поступления, источник %s",
    async (location) => {
      const missing = {
        isAxiosError: true,
        response: { status: 404, data: { error: "Поступление не найдено" } },
      };
      const save = vi.fn().mockRejectedValue(missing);
      const load = vi.fn().mockRejectedValue(missing);
      const reload = vi.fn().mockRejectedValue(missing);
      const scope = fork({
        values:
          location === "receipt"
            ? [
                [receipts.$receiptId, "group"],
                [receipts.$receipt, groupPayment],
              ]
            : [],
        handlers: [
          ...lessonListLoadHandlers(),
          [draft.createRefundFx, save],
          [refundSource.loadRefundSourceFx, load],
          [receipts.loadReceiptFx, reload],
        ],
      });
      const refresh = vi.fn();
      createWatch({ unit: receipts.receiptDataRefreshRequested, scope, fn: refresh });
      await allSettled(refunds.refundFormOpened, {
        scope,
        params: { location, payment: groupPayment },
      });
      await allSettled(draft.refundSubmitted, { scope, params: "one" });
      expect(scope.getState(refunds.$error)).toBe("Поступление не найдено");
      expect(scope.getState(refunds.$source)).toBeNull();
      expect(scope.getState(draft.$draft)).toBeNull();
      expect(refresh).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ affectedLessonIds: ["a", "b"] })
      );
      expect(load).toHaveBeenCalledTimes(1);
      expect(reload).toHaveBeenCalledTimes(location === "receipt" ? 1 : 0);
      await allSettled(draft.refundSubmitted, { scope, params: "two" });
      expect(save).toHaveBeenCalledTimes(1);
    }
  );

  it("обновляет полностью возвращённый урок после конфликта и закрытия формы", async () => {
    const updated = {
      ...paidLesson,
      paymentReceiptId: "solo",
      refundedAmount: 1000,
      refundRevision: 1,
    };
    const returned: PaymentReceipt = {
      ...groupPayment,
      id: "solo",
      isStandalone: true,
      revision: "returned",
      receivedAmount: 1000,
      allocations: [{ ...groupPayment.allocations[0], receivedAmount: 1000, refundedAmount: 1000 }],
      refunds: [
        {
          id: "full",
          date: "2025-12-05",
          amount: 1000,
          allocations: [{ allocationId: "one", amount: 1000 }],
        },
      ],
    };
    const refresh = vi.fn().mockResolvedValue(updated);
    const save = vi.fn().mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { error: "Данные изменились" } },
    });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [draft.createRefundFx, save],
        [refundSource.loadRefundSourceFx, () => returned],
        [refreshPaidLessonFx, refresh],
      ],
    });
    await allSettled(view.viewDialogOpened, { scope, params: paidLesson });
    await allSettled(refunds.lessonRefundOpened, { scope, params: paidLesson });
    await allSettled(draft.refundSubmitted, { scope, params: "one" });
    expect(scope.getState(refunds.$error)).toContain("0 ₽");
    expect(scope.getState(draft.$draft)).toBeNull();
    await allSettled(refunds.refundClosed, { scope });
    expect(refresh).toHaveBeenCalledWith(paidLesson.id);
    expect(scope.getState(view.$viewingLesson)).toEqual(updated);
  });

  it("обновляет данные после записи возврата при уходе с уроков на другую страницу", async () => {
    let finish!: (value: PaymentReceiptMutationResult) => void;
    const pending = new Promise<PaymentReceiptMutationResult>((resolve) => {
      finish = resolve;
    });
    const save = vi.fn().mockReturnValue(pending);
    const scope = fork({ handlers: [...lessonListLoadHandlers(), [draft.createRefundFx, save]] });
    const changed = vi.fn();
    createWatch({ unit: receipts.receiptMutationSucceeded, scope, fn: changed });
    await allSettled(refunds.lessonRefundOpened, { scope, params: paidLesson });
    const submitting = allSettled(draft.refundSubmitted, { scope, params: "one" });
    scopeBind(PaymentDialogsGate.close, { scope })({});
    expect(scope.getState(draft.$draft)).toBeNull();
    finish(result);
    await submitting;
    expect(changed).toHaveBeenCalledExactlyOnceWith(result);
    expect(scope.getState(refunds.$confirmation)).toBeNull();
    expect(scope.getState(refunds.$target)).toBeNull();
  });

  it("предлагает текущую долю из урока и сохраняет перераспределение в копейках", async () => {
    const save = vi.fn().mockResolvedValue(result);
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [refundSource.loadRefundSourceFx, () => groupPayment],
        [draft.createRefundFx, save],
      ],
    });
    const changed = vi.fn();
    createWatch({ unit: receipts.receiptMutationSucceeded, scope, fn: changed });
    await allSettled(refunds.lessonRefundOpened, { scope, params: groupLesson });
    expect(scope.getState(draft.$draft)?.amount).toBe("1200");
    await allSettled(draft.amountChanged, { scope, params: "500,01" });
    await allSettled(draft.allocationOpened, { scope });
    expect(scope.getState(draft.$draft)?.shares).toEqual(["500,01", "0"]);
    await setShares(scope, ["100.01", "400"]);
    await allSettled(draft.refundSubmitted, { scope, params: "request-1" });
    expect(save).toHaveBeenCalledWith({
      id: "group",
      kind: "receipt",
      lessonId: "a",
      expectedRevision: "v1",
      requestId: "request-1",
      date: expect.any(String),
      amountKopecks: 50001,
      allocations: [
        { allocationId: "one", amountKopecks: 10001 },
        { allocationId: "two", amountKopecks: 40000 },
      ],
    });
    expect(changed).toHaveBeenCalledWith(result);
    expect(scope.getState(draft.$draft)).toBeNull();
  });

  it("предлагает весь остаток и сохраняет долю удалённого урока без якоря", async () => {
    const save = vi.fn().mockResolvedValue(result);
    const scope = fork({ handlers: [...lessonListLoadHandlers(), [draft.createRefundFx, save]] });
    const payment = {
      ...partialPayment,
      allocations: partialPayment.allocations.map((item) => ({ ...item, lessonId: null })),
    };
    await allSettled(refunds.refundFormOpened, { scope, params: { location: "receipt", payment } });
    expect(scope.getState(draft.$draft)).toMatchObject({ amount: "1700", shares: ["900", "800"] });
    await allSettled(draft.amountChanged, { scope, params: "0,01" });
    await setShares(scope, ["0", "0,01"]);
    await allSettled(draft.refundSubmitted, { scope, params: "request-1" });
    expect(save.mock.calls[0][0]).toMatchObject({
      amountKopecks: 1,
      allocations: [
        { allocationId: "one", amountKopecks: 0 },
        { allocationId: "two", amountKopecks: 1 },
      ],
    });
    expect(save.mock.calls[0][0]).not.toHaveProperty("lessonId");
  });

  it("не отправляет неверную сумму, доли, дату или черновик после закрытия", async () => {
    const save = vi.fn();
    const scope = fork({ handlers: [[draft.createRefundFx, save]] });
    await allSettled(refunds.refundFormOpened, { scope, params: fromHistory });
    const submit = () => allSettled(draft.refundSubmitted, { scope, params: "request-1" });
    for (const amount of ["0", "-1", "1,001", "2000,01", "1000"]) {
      await allSettled(draft.amountChanged, { scope, params: amount });
      await submit();
    }
    for (const shares of [
      ["999", "1.000"],
      ["0", "1000"],
      ["1000", "-0"],
      ["1000", ""],
    ]) {
      await setShares(scope, shares);
      await submit();
    }
    await setShares(scope, ["1000", "0"]);
    for (const date of ["2025-11-23", "2099-12-02", "2025-11-31", ""]) {
      await allSettled(draft.dayChanged, { scope, params: date });
      await submit();
    }
    await allSettled(draft.dayChanged, { scope, params: groupPayment.date });
    expect(scope.getState(draft.$validation)?.invalid).toBe(false);
    await allSettled(refunds.refundClosed, { scope });
    await submit();
    expect(save).not.toHaveBeenCalled();
  });

  it("защищает от двойного нажатия и повторяет тот же запрос после потери ответа", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(result);
    const scope = fork({ handlers: [...lessonListLoadHandlers(), [draft.createRefundFx, save]] });
    await allSettled(refunds.lessonRefundOpened, { scope, params: paidLesson });
    const submit = scopeBind(draft.refundSubmitted, { scope });
    submit("one");
    submit("double");
    await allSettled(scope);
    expect(save).toHaveBeenCalledTimes(1);
    expect(scope.getState(refunds.$error)).toBeTruthy();
    await allSettled(draft.refundSubmitted, { scope, params: "retry" });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0][0]).toEqual(save.mock.calls[1][0]);
    expect(save.mock.calls[0][0]).toMatchObject({
      kind: "single",
      id: "a",
      lessonId: "a",
      expectedRevision: paidLesson.updatedAt,
      allocations: [{ allocationId: "a", amountKopecks: 100000 }],
    });
  });

  it("заново показывает остаток после конфликта и ждёт нового подтверждения", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: "Данные изменились" } },
      })
      .mockResolvedValueOnce(result);
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [refundSource.loadRefundSourceFx, () => partialPayment],
        [draft.createRefundFx, save],
      ],
    });
    await allSettled(refunds.refundFormOpened, { scope, params: fromHistory });
    await allSettled(draft.refundSubmitted, { scope, params: "one" });
    expect(scope.getState(refunds.$error)).toMatch(/изменились/);
    expect(scope.getState(draft.$draft)?.amount).toBe("1700");
    expect(save).toHaveBeenCalledTimes(1);
    await allSettled(draft.refundSubmitted, { scope, params: "two" });
    expect(save.mock.calls[1][0]).toMatchObject({
      requestId: "two",
      expectedRevision: "v2",
      amountKopecks: 170000,
    });
  });

  it("не позволяет вернуть деньги за долю после переноса и не открывает окно после выхода", async () => {
    const moved = {
      ...groupPayment,
      allocations: groupPayment.allocations.map((item) => ({ ...item, lessonId: null })),
    };
    const save = vi.fn();
    const scope = fork({
      handlers: [
        [
          refundSource.loadRefundSourceFx,
          vi.fn().mockResolvedValueOnce(moved).mockResolvedValueOnce(groupPayment),
        ],
        [draft.createRefundFx, save],
      ],
    });
    await allSettled(refunds.lessonRefundOpened, { scope, params: groupLesson });
    await allSettled(draft.refundSubmitted, { scope, params: "one" });
    expect(save).not.toHaveBeenCalled();
    expect(scope.getState(refunds.$error)).toBeTruthy();
    scopeBind(refunds.lessonRefundOpened, { scope })(groupLesson);
    await allSettled(userModel.tutorSessionCleared, { scope });
    expect(scope.getState(draft.$draft)).toBeNull();
    expect(scope.getState(refunds.$error)).toBeNull();
  });

  it("при пустой сумме оплаты не предлагает вернуть цену урока", async () => {
    const scope = fork();
    for (const receivedAmount of [0, null]) {
      await allSettled(refunds.lessonRefundOpened, {
        scope,
        params: { ...paidLesson, receivedAmount },
      });
      expect(scope.getState(draft.$draft)).toBeNull();
    }
  });

  it("не показывает подтверждение и не перечитывает данные при завершении записи в другой сессии", async () => {
    const save = vi.fn().mockResolvedValue(result);
    const scope = fork({ handlers: [...lessonListLoadHandlers(), [draft.createRefundFx, save]] });
    const changed = vi.fn();
    createWatch({ unit: receipts.receiptMutationSucceeded, scope, fn: changed });
    await allSettled(refunds.lessonRefundOpened, { scope, params: paidLesson });
    scopeBind(draft.refundSubmitted, { scope })("one");
    await allSettled(userModel.tutorSessionCleared, { scope });
    expect(save).toHaveBeenCalledTimes(1);
    expect(changed).not.toHaveBeenCalled();
    expect(scope.getState(refunds.$confirmation)).toBeNull();
    expect(scope.getState(draft.$draft)).toBeNull();
  });
});

const twoRefunds: PaymentReceipt = {
  ...partialPayment,
  allocations: [
    { ...partialPayment.allocations[0], refundedAmount: 500 },
    partialPayment.allocations[1],
  ],
  refunds: [
    ...partialPayment.refunds,
    {
      id: "second",
      date: "2025-12-06",
      amount: 200,
      allocations: [{ allocationId: "one", amount: 200 }],
    },
  ],
};
const conflict409 = {
  isAxiosError: true,
  response: { status: 409, data: { error: "Данные изменились" } },
};

describe("Исключение возврата", () => {
  it("считает остаток после исключения только выбранного возврата точно до копейки", async () => {
    const payment: PaymentReceipt = {
      ...partialPayment,
      receivedAmount: 0.4,
      allocations: [{ ...partialPayment.allocations[0], receivedAmount: 0.4, refundedAmount: 0.3 }],
      refunds: [
        {
          ...partialPayment.refunds[0],
          amount: 0.2,
          allocations: [{ allocationId: "one", amount: 0.2 }],
        },
        {
          id: "other",
          date: "2025-12-06",
          amount: 0.1,
          allocations: [{ allocationId: "one", amount: 0.1 }],
        },
      ],
    };
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [refundSource.loadRefundSourceFx, () => payment],
        [details.voidRefundFx, () => result],
      ],
    });
    await allSettled(refunds.refundDetailsOpened, {
      scope,
      params: { receiptId: "group", refundId: "refund" },
    });
    expect(scope.getState(details.$available)).toBe(0.1);
    await allSettled(details.stageChanged, { scope, params: "confirm" });
    expect(scope.getState(details.$available)).toBe(0.3);
    await allSettled(details.stageChanged, { scope, params: "refund" });
    expect(scope.getState(details.$available)).toBe(0.1);
    await allSettled(details.stageChanged, { scope, params: "confirm" });
    await allSettled(details.exclusionConfirmed, { scope, params: "one" });
    expect(scope.getState(details.$stage)).toBe("done");
    expect(scope.getState(details.$available)).toBe(0.3);
  });

  it.each(["close", "switch", "history"] as const)(
    "не открывает детали закрытого родительского поступления, действие %s",
    async (action) => {
      let finish!: (payment: PaymentReceipt) => void;
      const slow = new Promise<PaymentReceipt>((resolve) => {
        finish = resolve;
      });
      const scope = fork({
        values: [
          [receipts.$receiptId, "group"],
          [receipts.$receipt, partialPayment],
        ],
        handlers: [
          [refundSource.loadRefundSourceFx, () => slow],
          [receipts.loadReceiptFx, ({ id }: { id: string }) => ({ ...groupPayment, id })],
        ],
      });
      const waiting = allSettled(refunds.refundDetailsOpened, {
        scope,
        params: {
          receiptId: "group",
          refundId: "refund",
          fromReceipt: action !== "history",
        },
      });
      if (action === "switch") scopeBind(receipts.receiptDialogOpened, { scope })("other");
      else scopeBind(receipts.receiptDialogClosed, { scope })();
      finish(partialPayment);
      await waiting;
      expect({
        target: scope.getState(refunds.$target),
        source: scope.getState(refunds.$source),
        selected: scope.getState(details.$selected),
      }).toEqual(
        action === "history"
          ? {
              target: expect.objectContaining({ id: "group" }),
              source: expect.objectContaining({ id: "group" }),
              selected: expect.objectContaining({ id: "refund" }),
            }
          : { target: null, source: null, selected: null }
      );
    }
  );

  it.each([true, false])(
    "сохраняет именно выбранную вторую запись после конфликта, запись существует %s",
    async (stillExists) => {
      const reloaded = {
        ...twoRefunds,
        revision: "v3",
        refunds: stillExists ? twoRefunds.refunds : partialPayment.refunds,
        allocations: stillExists ? twoRefunds.allocations : partialPayment.allocations,
      };
      const load = vi.fn().mockResolvedValueOnce(twoRefunds).mockResolvedValueOnce(reloaded);
      const save = vi.fn().mockRejectedValueOnce(conflict409).mockResolvedValueOnce(result);
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [refundSource.loadRefundSourceFx, load],
          [details.voidRefundFx, save],
        ],
      });
      await allSettled(refunds.refundDetailsOpened, {
        scope,
        params: { receiptId: "group", refundId: "refund" },
      });
      await allSettled(details.stageChanged, { scope, params: "payment" });
      await allSettled(details.recordSelected, { scope, params: "second" });
      await allSettled(details.stageChanged, { scope, params: "confirm" });
      await allSettled(details.exclusionConfirmed, { scope, params: "one" });
      expect(save).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ refundId: "second" }));
      expect(load).toHaveBeenCalledTimes(2);
      expect(scope.getState(details.$selected)?.id ?? null).toBe(stillExists ? "second" : null);
      expect(scope.getState(refunds.$error)).toMatch(
        stillExists ? /Данные изменились/ : /недоступен/
      );
      expect(scope.getState(details.$stage)).toBe("refund");
      await allSettled(details.exclusionConfirmed, { scope, params: "two" });
      expect(save).toHaveBeenCalledTimes(1);
      await allSettled(details.stageChanged, { scope, params: "confirm" });
      await allSettled(details.exclusionConfirmed, { scope, params: "two" });
      expect(save).toHaveBeenCalledTimes(stillExists ? 2 : 1);
      expect(save).toHaveBeenLastCalledWith({
        id: "group",
        refundId: "second",
        input: {
          expectedRevision: stillExists ? "v3" : "v2",
          requestId: stillExists ? "two" : "one",
          confirmed: true,
        },
      });
    }
  );
  it.each([true, false])(
    "обновляет отчёты после исключения только в той же сессии, та же сессия %s",
    async (sameSession) => {
      let finish!: (value: PaymentReceiptMutationResult) => void;
      const pending = new Promise<PaymentReceiptMutationResult>((resolve) => {
        finish = resolve;
      });
      const save = vi.fn().mockReturnValue(pending);
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [refundSource.loadRefundSourceFx, () => partialPayment],
          [details.voidRefundFx, save],
        ],
      });
      const changed = vi.fn();
      createWatch({ unit: receipts.receiptMutationSucceeded, scope, fn: changed });
      await allSettled(refunds.refundDetailsOpened, {
        scope,
        params: { receiptId: "group", refundId: "refund" },
      });
      await allSettled(details.stageChanged, { scope, params: "confirm" });
      const submitting = allSettled(details.exclusionConfirmed, { scope, params: "one" });
      if (sameSession) scopeBind(PaymentDialogsGate.close, { scope })({});
      else scopeBind(userModel.tutorSessionCleared, { scope })();
      finish(result);
      await submitting;
      expect(changed.mock.calls).toEqual(sameSession ? [[result]] : []);
      expect(scope.getState(refunds.$target)).toBeNull();
    }
  );
});
