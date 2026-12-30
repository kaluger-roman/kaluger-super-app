import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { lessonCallsModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { theme, toDateKey } from "@shared";

import {
  lessonCancellationModel,
  lessonsModel,
  paymentRefundsModel,
  refundDraftModel,
} from "../../../models";
import { groupPayment, paidLesson } from "../../../models/__tests__/refundFixtures";
import { LessonDialogs } from "../../LessonDialogs";
import { LessonCard } from "../../LessonsList/components/LessonCard";
import { RefundCancellation } from "../RefundCancellation";
import { RefundDialogs } from "../RefundDialogs";

const showCard = (receivedAmount: number, refundedAmount: number, isPaid = true) => {
  const open = vi.fn();
  render(
    <Provider value={fork()}>
      <ThemeProvider theme={theme}>
        <LessonCard
          lesson={{ ...paidLesson, receivedAmount, refundedAmount, isPaid }}
          onCardClick={open}
        />
      </ThemeProvider>
    </Provider>
  );
  return open;
};

describe("Возврат из урока", () => {
  it("shows the individual receipt dates when confirming a transfer after refunds", async () => {
    const scope = fork({
      handlers: [
        [
          lessonCancellationModel.getCancellationInfoFx,
          () => ({
            kind: "refund",
            revision: "v1",
            receivedAmount: 1000,
            refundedAmount: 50,
            remainingAmount: 950,
            nextLesson: null,
            payments: [
              { receiptId: "first", amount: 200, date: "2025-11-25T10:00:00Z" },
              { receiptId: "second", amount: 800, date: "2025-11-26T10:00:00Z" },
            ],
          }),
        ],
      ],
    });
    await allSettled(lessonCancellationModel.lessonCancelRequested, { scope, params: paidLesson });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <RefundCancellation />
        </ThemeProvider>
      </Provider>
    );
    const receipts = within(screen.getByRole("region", { name: "Поступления по уроку" }));
    expect(receipts.getByText(/25\.11\.2025/)).toBeVisible();
    expect(receipts.getByText(/26\.11\.2025/)).toBeVisible();
    expect(receipts.getByText(/^200\s*₽$/)).toBeVisible();
    expect(receipts.getByText(/^800\s*₽$/)).toBeVisible();
  });

  it.each([
    [700, 0, "700 ₽"],
    [1200, 0, "1 200 ₽"],
    [1000, 1000, "0 ₽"],
  ])("показывает подсказку при получении %i и возврате %i", async (received, returned, display) => {
    const open = showCard(received, returned);
    const button = screen.getByRole("button", {
      name: /Зачтено .*Оплата отличается от стоимости урока/,
    });
    await userEvent.tab();
    expect(button).toHaveFocus();
    const tooltip = within(await screen.findByRole("tooltip"));
    expect(tooltip.getByText(display, { exact: true })).toBeVisible();
    const balances = tooltip.queryAllByRole("group", { name: "Осталось за урок" });
    expect(balances).toHaveLength(returned ? 1 : 0);
    expect(
      balances.flatMap((balance) => within(balance).queryAllByText("Осталось за урок"))
    ).toHaveLength(returned ? 1 : 0);
    expect(
      balances.flatMap((balance) => within(balance).queryAllByText(display, { exact: true }))
    ).toHaveLength(returned ? 1 : 0);
    expect(tooltip.queryAllByText("Осталось за урок")).toHaveLength(returned ? 1 : 0);
    await userEvent.click(button);
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Возврат" })).not.toBeInTheDocument();
  });

  it.each([
    [1200, 200, true],
    [1000, 0, true],
    [0, 0, false],
  ] as const)(
    "скрывает подсказку при совпадении или без оплаты %i − %i",
    (received, returned, isPaid) => {
      showCard(received, returned, isPaid);
      expect(screen.queryByRole("button", { name: /Оплата отличается/ })).not.toBeInTheDocument();
    }
  );

  it("открывает с клавиатуры только одну форму, показывает расчётную дату и подтверждение после записи", async () => {
    const save = vi.fn().mockResolvedValue({ receiptId: "saved", affectedLessonIds: ["a"] });
    const scope = fork({
      values: [
        [lessonsModel.$viewingLesson, paidLesson],
        [lessonsModel.$isViewDialogOpen, true],
      ],
      handlers: [
        ...lessonListLoadHandlers(),
        [lessonCallsModel.loadLessonCallsFx, () => []],
        [refundDraftModel.createRefundFx, save],
        [
          lessonsModel.refreshPaidLessonFx,
          () => ({ ...paidLesson, refundedAmount: 1000, paymentReceiptId: "saved" }),
        ],
      ],
    });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <LessonDialogs />
          </LocalizationProvider>
        </ThemeProvider>
      </Provider>
    );
    const open = screen.getByRole("button", { name: "Возврат" });
    act(() => open.focus());
    await userEvent.keyboard("{Enter}");
    const form = within(await screen.findByRole("dialog", { name: "Возврат" }));
    expect(form.getByLabelText("Сумма возврата")).toHaveValue("1000");
    expect(form.getByRole("button", { name: /^Выберите дату/ })).toBeVisible();
    expect(form.getByText(/Дата оплаты не указана/)).toBeVisible();
    expect(form.getByText(/Оплата · 25/)).toBeVisible();
    fireEvent.change(form.getByLabelText("Сумма возврата"), { target: { value: "0,001" } });
    expect(form.getByRole("button", { name: "Сохранить" })).toBeDisabled();
    await userEvent.click(form.getByRole("button", { name: "Отмена" }));
    expect(save).not.toHaveBeenCalled();
    act(() => open.focus());
    await userEvent.keyboard(" ");
    await userEvent.click(await screen.findByRole("button", { name: "Сохранить" }));
    expect(await screen.findByText(/Записан возврат 1\s000\s₽ от/)).toBeVisible();
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Возврат" })).not.toBeInTheDocument();
    expect(screen.getByText(/Осталось за урок/)).toHaveTextContent(/^Осталось за урок\s*0\s*₽$/);
    expect(screen.getByRole("button", { name: "Закрыть подтверждение возврата" })).toBeVisible();
  });
});

describe("Распределение возврата", () => {
  it("показывает дату черновика, отправляет её и после конфликта показывает заново выбранную дату", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: "Данные изменились" } },
      })
      .mockResolvedValueOnce({ receiptId: "group", affectedLessonIds: ["a", "b"] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [refundDraftModel.createRefundFx, save],
        [paymentRefundsModel.loadRefundSourceFx, () => ({ ...groupPayment, revision: "v2" })],
      ],
    });
    await allSettled(paymentRefundsModel.refundFormOpened, {
      scope,
      params: { location: "history", payment: groupPayment },
    });
    const day = "2025-11-25";
    await allSettled(refundDraftModel.dayChanged, { scope, params: day });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <RefundDialogs />
          </LocalizationProvider>
        </ThemeProvider>
      </Provider>
    );
    const nameFor = (date: string) =>
      "Выберите дату, выбрана дата " +
      new AdapterDateFns().format(new Date(date + "T00:00:00"), "fullDate");
    expect(screen.getByRole("button", { name: nameFor(day) })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ date: day }));
    const refreshedDay = toDateKey(new Date());
    expect(await screen.findByRole("button", { name: nameFor(refreshedDay) })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ date: refreshedDay, expectedRevision: "v2" })
    );
  });

  it("показывает одновременно ошибку конкретной доли и общее превышение", async () => {
    const scope = fork();
    await allSettled(paymentRefundsModel.refundFormOpened, {
      scope,
      params: { location: "history", payment: groupPayment },
    });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <RefundDialogs />
          </LocalizationProvider>
        </ThemeProvider>
      </Provider>
    );
    const form = within(screen.getByRole("dialog", { name: "Возврат" }));
    fireEvent.change(form.getByLabelText("Сумма возврата"), { target: { value: "500" } });
    const [first, second] = form.getAllByRole("textbox", { name: /^Возврат за / });
    fireEvent.change(first, { target: { value: "100" } });
    fireEvent.change(second, { target: { value: "900" } });
    expect(form.getByText("Укажите от 0 ₽ до доступной суммы за каждый урок.")).toBeVisible();
    expect(form.getByText(/Сумма превышена на/)).toHaveTextContent(
      /^Сумма превышена на\s*500\s*₽$/
    );
    expect(second).toHaveAttribute("aria-invalid", "true");
    expect(form.getByRole("button", { name: "Сохранить" })).toBeDisabled();
    fireEvent.change(second, { target: { value: "400" } });
    expect(form.queryByText(/Сумма превышена на|Укажите от 0 ₽/)).toBeNull();
    expect(second).toHaveAttribute("aria-invalid", "false");
    expect(form.getByText(/Распределено/)).toHaveTextContent(/^Распределено\s*500\s*₽ из 500\s*₽$/);
    expect(form.getByRole("button", { name: "Сохранить" })).toBeEnabled();
  });
});
