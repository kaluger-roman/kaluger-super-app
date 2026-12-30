import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { theme } from "@shared";
import type { PaymentCandidate, PaymentReceipt } from "@shared";

import {
  paymentCandidatesModel,
  paymentReceiptEditorModel,
  paymentReceiptsModel,
} from "../../../models";
import type { CandidateRequest } from "../../../models/paymentCandidates.types";
import { PaymentReceiptDialog } from "../PaymentReceiptDialog";

const receipt: PaymentReceipt = {
  kind: "receipt",
  isStandalone: false,
  refunds: [],
  id: "receipt-1",
  revision: "opaque-version",
  studentId: "pupil",
  student: { name: "Михаил Петров", archived: false },
  studentName: "Михаил Петров",
  date: "2026-11-30",
  receivedAmount: 3000,
  allocations: [
    {
      allocationId: "share-1",
      refundedAmount: 0,
      lessonId: null,
      subject: "MATHEMATICS",
      lessonType: "SCHOOL",
      lessonStartTime: "2026-12-01T10:00:00.000Z",
      lessonEndTime: "2026-12-01T11:00:00.000Z",
      lessonStatus: "COMPLETED",
      price: 1200,
      receivedAmount: 1200,
      isTaxExempt: false,
      taxIndependent: false,
      tax: null,
      commissionCredit: null,
    },
    {
      allocationId: "share-2",
      refundedAmount: 0,
      lessonId: "live-lesson",
      subject: "PHYSICS",
      lessonType: "SCHOOL",
      lessonStartTime: "2026-12-03T10:00:00.000Z",
      lessonEndTime: "2026-12-03T11:00:00.000Z",
      lessonStatus: "SCHEDULED",
      price: 1800,
      receivedAmount: 1800,
      isTaxExempt: false,
      taxIndependent: false,
      tax: null,
      commissionCredit: null,
    },
  ],
};

const renderReceipt = async (scope: ReturnType<typeof fork>) => {
  await allSettled(paymentReceiptsModel.receiptDialogOpened, { scope, params: receipt.id });
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <LocalizationProvider dateAdapter={AdapterDateFns}>
          <PaymentReceiptDialog />
        </LocalizationProvider>
      </ThemeProvider>
    </Provider>
  );
};

describe("PaymentReceiptDialog", () => {
  it("uses the current balance of a candidate that remains selected after a page reload", async () => {
    const candidate: PaymentCandidate = {
      id: "added-lesson",
      subject: "MATHEMATICS",
      lessonType: "SCHOOL",
      status: "COMPLETED",
      startTime: "2026-11-29T10:00:00.000Z",
      endTime: "2026-11-29T11:00:00.000Z",
      price: 1000,
      receivedAmount: 200,
      refundedAmount: 0,
      remainingAmount: 800,
      isTaxExempt: false,
      updatedAt: "2026-11-29T09:00:00.000Z",
    };
    const latest = {
      ...candidate,
      receivedAmount: 700,
      remainingAmount: 300,
      updatedAt: "2026-11-30T09:00:00.000Z",
    };
    const scope = fork({
      handlers: [
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
        [
          paymentCandidatesModel.loadCandidatesFx,
          ({ query }: CandidateRequest) => ({
            lessons: [query.mode === "after" ? latest : candidate],
            total: 1,
            nextCursor: null,
          }),
        ],
      ],
    });
    await renderReceipt(scope);
    await userEvent.click(screen.getByRole("button", { name: "Изменить поступление" }));
    await userEvent.click(screen.getByRole("button", { name: "Добавить уроки" }));
    const choices = await screen.findByRole("group", { name: "Доступные уроки" });
    await userEvent.click(within(choices).getByRole("checkbox"));
    await userEvent.click(screen.getByRole("tab", { name: "Предстоящие" }));
    const updatedChoices = await screen.findByRole("group", { name: "Доступные уроки" });
    expect(within(updatedChoices).getByRole("checkbox")).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Добавить выбранные" }));
    expect(scope.getState(paymentReceiptEditorModel.$addedCandidates)).toEqual([latest]);
    expect(screen.getByRole("textbox", { name: /Зачтено за 29 ноября/ })).toHaveValue("300");
  });

  it("исправляет налог только выбранной доли поступления", async () => {
    const update = vi.fn().mockResolvedValue({ receiptId: receipt.id, affectedLessonIds: [] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
        [paymentReceiptsModel.updateReceiptFx, update],
      ],
    });
    await renderReceipt(scope);
    await userEvent.click(screen.getByRole("button", { name: "Изменить поступление" }));
    const selected = screen.getByRole("checkbox", { name: /Без налога за 3 декабря/ });
    expect(selected).not.toBeChecked();
    await userEvent.click(selected);
    await userEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    expect(update).toHaveBeenCalledWith({
      id: receipt.id,
      input: {
        requestId: expect.any(String),
        expectedRevision: receipt.revision,
        date: receipt.date,
        amountKopecks: 300000,
        allocations: [
          { allocationId: "share-1", amountKopecks: 120000 },
          { allocationId: "share-2", amountKopecks: 180000, isTaxExempt: true },
        ],
      },
    });
  });

  it("preserves a dependent share's tax setting when its checkbox is returned to the starting value", async () => {
    const update = vi.fn().mockResolvedValue({ receiptId: receipt.id, affectedLessonIds: [] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
        [paymentReceiptsModel.updateReceiptFx, update],
      ],
    });
    await renderReceipt(scope);
    await userEvent.click(screen.getByRole("button", { name: "Изменить поступление" }));
    const selected = screen.getByRole("checkbox", { name: /Без налога за 3 декабря/ });
    await userEvent.click(selected);
    await userEvent.click(selected);
    expect(selected).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    expect(update).toHaveBeenCalledWith({
      id: receipt.id,
      input: {
        requestId: expect.any(String),
        expectedRevision: receipt.revision,
        date: receipt.date,
        amountKopecks: 300000,
        allocations: [
          { allocationId: "share-1", amountKopecks: 120000 },
          { allocationId: "share-2", amountKopecks: 180000 },
        ],
      },
    });
  });

  it("помечает расчётную дату отдельной оплаты удалённого урока", async () => {
    const savedPayment = {
      ...receipt,
      receivedAmount: 1200,
      allocations: [{ ...receipt.allocations[0], hasPaymentDate: false }],
    };
    const scope = fork({
      handlers: [[paymentReceiptsModel.loadReceiptFx, () => savedPayment]],
    });
    await renderReceipt(scope);

    const dialog = screen.getByRole("dialog", { name: "Детали поступления" });
    expect(within(dialog).getByText("Дата оплаты не указана")).toBeVisible();
    expect(within(dialog).getByText(/Урок удалён/)).toBeVisible();

    await userEvent.click(within(dialog).getByRole("button", { name: "Изменить поступление" }));
    const edit = screen.getByRole("dialog", { name: "Изменить поступление" });
    expect(within(edit).getByText("Дата оплаты не указана. Показан день из отчёта.")).toBeVisible();
  });

  it.each([false, true])(
    "передаёт подтверждение исходного дня оплаты только по явному выбору (%s)",
    async (confirm) => {
      const allocation = { ...receipt.allocations[1], hasPaymentDate: false, refundedAmount: 300 };
      const savedPayment = {
        ...receipt,
        isStandalone: true,
        receivedAmount: allocation.receivedAmount,
        allocations: [allocation],
        refunds: [
          {
            id: "refund-1",
            date: "2026-12-05",
            amount: 300,
            allocations: [{ allocationId: allocation.allocationId, amount: 300 }],
          },
        ],
      };
      const update = vi.fn().mockResolvedValue({ receiptId: receipt.id, affectedLessonIds: [] });
      const scope = fork({
        handlers: [
          ...lessonListLoadHandlers(),
          [paymentReceiptsModel.loadReceiptFx, () => savedPayment],
          [paymentReceiptsModel.updateReceiptFx, update],
        ],
      });
      const user = userEvent.setup();
      await renderReceipt(scope);
      await user.click(screen.getByRole("button", { name: "Изменить поступление" }));
      const edit = screen.getByRole("dialog", { name: "Изменить поступление" });
      const confirmation = within(edit).getByRole("checkbox", { name: "Подтвердить дату оплаты" });
      expect(confirmation).not.toBeChecked();
      if (confirm) await user.click(confirmation);
      await user.click(within(edit).getByRole("button", { name: "Сохранить изменения" }));
      expect(update).toHaveBeenCalledExactlyOnceWith({
        id: receipt.id,
        input: {
          requestId: expect.any(String),
          expectedRevision: receipt.revision,
          date: receipt.date,
          amountKopecks: 180000,
          allocations: [{ allocationId: allocation.allocationId, amountKopecks: 180000 }],
          ...(confirm && { confirmDate: true }),
        },
      });
    }
  );

  it("разрешает сохранить нулевую отдельную оплату после исключения возвратов", async () => {
    const allocation = receipt.allocations[1];
    const savedPayment = {
      ...receipt,
      isStandalone: true,
      receivedAmount: allocation.receivedAmount,
      allocations: [allocation],
    };
    const update = vi.fn().mockResolvedValue({ receiptId: receipt.id, affectedLessonIds: [] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.loadReceiptFx, () => savedPayment],
        [paymentReceiptsModel.updateReceiptFx, update],
      ],
    });
    const user = userEvent.setup();
    await renderReceipt(scope);
    await user.click(screen.getByRole("button", { name: "Изменить поступление" }));
    const edit = screen.getByRole("dialog", { name: "Изменить поступление" });
    const total = within(edit).getByRole("textbox", { name: "Получено" });
    const share = within(edit).getByRole("textbox", { name: /Зачтено за/ });
    const save = within(edit).getByRole("button", { name: "Сохранить изменения" });
    await user.clear(total);
    await user.clear(share);
    expect(save).toBeDisabled();
    await user.type(total, "0");
    await user.type(share, "0");
    expect(save).toBeEnabled();
    await user.click(save);
    expect(update).toHaveBeenCalledExactlyOnceWith({
      id: receipt.id,
      input: {
        requestId: expect.any(String),
        expectedRevision: receipt.revision,
        date: receipt.date,
        amountKopecks: 0,
        allocations: [{ allocationId: allocation.allocationId, amountKopecks: 0 }],
      },
    });
  });

  it("оставляет ошибку в диалоге и повторяет правку с тем же ключом", async () => {
    const update = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ receiptId: receipt.id, affectedLessonIds: [] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
        [paymentReceiptsModel.updateReceiptFx, update],
      ],
    });
    const user = userEvent.setup();
    await renderReceipt(scope);
    const lessons = within(screen.getByRole("list", { name: "Уроки поступления" }));
    expect(lessons.getByText(/Урок удалён/)).toBeVisible();
    expect(lessons.getAllByRole("button", { name: /Открыть урок/ })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Изменить поступление" }));
    await user.click(screen.getByRole("button", { name: /Исключить урок 1 декабря/i }));

    const save = screen.getByRole("button", { name: "Сохранить изменения" });
    expect(save).toBeDisabled();
    const share = screen.getByRole("textbox", { name: /Зачтено за 3 декабря/ });
    await user.clear(share);
    await user.type(share, "3000");
    await user.click(save);
    expect(await screen.findByText("Не удалось выполнить действие с поступлением")).toBeVisible();
    await user.click(save);

    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]).toEqual(update.mock.calls[0]);
    expect(update).toHaveBeenCalledWith({
      id: receipt.id,
      input: {
        requestId: expect.any(String),
        expectedRevision: receipt.revision,
        date: receipt.date,
        amountKopecks: 300000,
        allocations: [{ allocationId: "share-2", amountKopecks: 300000 }],
      },
    });
  });

  it("разделяет даже удалённую долю с собственной датой", async () => {
    const split = vi.fn(() => ({ receiptIds: ["a", "b"], affectedLessonIds: [] }));
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
        [paymentReceiptsModel.splitReceiptFx, split],
      ],
    });
    const user = userEvent.setup();
    await renderReceipt(scope);
    await user.click(screen.getByRole("button", { name: "Разделить" }));
    expect(screen.getByText(/После разделения/)).toBeVisible();
    const splitDialog = screen.getByRole("dialog", { name: "Разделить поступление" });
    const [deletedShareDate] = within(splitDialog).getAllByRole("group", {
      name: "Дата получения",
    });
    const [day] = within(deletedShareDate).getAllByRole("spinbutton");
    await user.click(day);
    await user.keyboard("29");
    await user.click(within(splitDialog).getByRole("button", { name: "Разделить" }));
    expect(split).toHaveBeenCalledWith({
      id: receipt.id,
      input: {
        requestId: expect.any(String),
        expectedRevision: receipt.revision,
        dates: [
          { allocationId: "share-1", date: "2026-11-29" },
          { allocationId: "share-2", date: receipt.date },
        ],
      },
    });
  });

  it("исключает поступление после подтверждения отсутствия денег", async () => {
    const remove = vi.fn(() => ({ receiptId: receipt.id, affectedLessonIds: [] }));
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
        [paymentReceiptsModel.voidReceiptFx, remove],
      ],
    });
    const user = userEvent.setup();
    await renderReceipt(scope);
    await user.click(screen.getByRole("button", { name: "Исключить ошибочную запись" }));
    const confirm = screen.getByRole("button", { name: "Исключить поступление" });
    expect(confirm).toBeDisabled();
    expect(remove).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("checkbox", { name: "Деньги по этому поступлению не приходили" })
    );
    await user.click(confirm);
    expect(remove).toHaveBeenCalledWith({
      id: receipt.id,
      input: {
        requestId: expect.any(String),
        expectedRevision: receipt.revision,
        confirmedNoMoney: true,
      },
    });
  });
});
