import { ThemeProvider } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { theme } from "@shared";

import {
  paymentRefundsModel as refunds,
  refundDetailsModel as details,
  paymentReceiptsModel as receipts,
  paymentReceiptEditorModel as editor,
  paymentReceiptEditorSubmitModel as submit,
} from "../../../models";
import { groupPayment, partialPayment, paidLesson } from "../../../models/__tests__/refundFixtures";
import { receiptToDraft } from "../../../models/paymentReceiptEditor.helpers";
import { LessonStatusIcons } from "../../LessonStatusIcons";
import { PaymentReceiptDialog } from "../../PaymentReceiptDialog";
import { RefundDialogs } from "../RefundDialogs";

describe("Детали возврата", () => {
  it("показывает исходную оплату вне периода, отменяет исключение и запрашивает подтверждение заново", async () => {
    const save = vi.fn().mockResolvedValue({ receiptId: "group", affectedLessonIds: ["a"] });
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [refunds.loadRefundSourceFx, () => partialPayment],
        [details.voidRefundFx, save],
      ],
    });
    await allSettled(refunds.refundDetailsOpened, {
      scope,
      params: { receiptId: "group", refundId: "refund" },
    });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <RefundDialogs />
        </ThemeProvider>
      </Provider>
    );
    await userEvent.click(screen.getByRole("button", { name: "Открыть исходное поступление" }));
    expect(screen.getByText(/Оплата · 24/)).toBeVisible();
    expect(screen.getByText(/2\s000\s₽/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "К возврату" }));
    await userEvent.click(screen.getByRole("button", { name: "Исключить запись" }));
    await userEvent.click(screen.getByRole("button", { name: "Назад" }));
    expect(save).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Исключить запись" }));
    const confirm = within(screen.getByRole("dialog", { name: "Исключить возврат?" }));
    expect(confirm.getByText("Возврат · 05.12.2025")).toBeVisible();
    expect(confirm.getByText(/−300\s₽/)).toBeVisible();
    await userEvent.click(confirm.getByRole("button", { name: "Исключить возврат" }));
    expect(await screen.findByText(/Из истории исключён возврат 300\s₽ от/)).toBeVisible();
    expect(save).toHaveBeenCalledWith({
      id: "group",
      refundId: "refund",
      input: { expectedRevision: "v2", requestId: expect.any(String), confirmed: true },
    });
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("при снятии отметки показывает причину и действующие возвраты", async () => {
    const scope = fork({
      handlers: [
        [refunds.loadRefundSourceFx, () => partialPayment],
        [receipts.loadReceiptFx, () => partialPayment],
      ],
    });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <LessonStatusIcons
            lesson={{ ...paidLesson, paymentReceiptId: "group", refundedAmount: 300 }}
          />
          <RefundDialogs />
          <PaymentReceiptDialog />
        </ThemeProvider>
      </Provider>
    );
    await userEvent.click(screen.getByRole("button", { name: /Оплачено — нажмите/ }));
    expect(await screen.findByText(/Снять отметку об оплате нельзя/)).toBeVisible();
    expect(screen.getByRole("button", { name: /Возврат · .*−300/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Подтвердить/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Открыть поступление" }));
    const receipt = within(await screen.findByRole("dialog", { name: "Детали поступления" }));
    expect(receipt.getByRole("button", { name: "Изменить поступление" })).toBeVisible();
    expect(scope.getState(refunds.$target)).toBeNull();
    expect(scope.getState(receipts.$receipt)?.id).toBe("group");
  });

  it("открывает обычные детали, если возврат уже исключён в другом сеансе", async () => {
    const scope = fork({
      handlers: [
        [refunds.loadRefundSourceFx, () => groupPayment],
        [receipts.loadReceiptFx, () => groupPayment],
      ],
    });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <LessonStatusIcons
            lesson={{ ...paidLesson, paymentReceiptId: "group", refundedAmount: 300 }}
          />
          <RefundDialogs />
          <PaymentReceiptDialog />
        </ThemeProvider>
      </Provider>
    );
    await userEvent.click(screen.getByRole("button", { name: /Оплачено — нажмите/ }));
    const receipt = within(await screen.findByRole("dialog", { name: "Детали поступления" }));
    expect(receipt.getByRole("button", { name: "Изменить поступление" })).toBeVisible();
    expect(screen.queryByText(/Снять отметку об оплате нельзя/)).not.toBeInTheDocument();
    expect(scope.getState(refunds.$target)).toBeNull();
  });

  it("оставляет доступными только допустимые правки поступления", async () => {
    const scope = fork({
      values: [
        [receipts.$receiptId, "group"],
        [receipts.$receipt, partialPayment],
      ],
    });
    const view = render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <PaymentReceiptDialog />
        </ThemeProvider>
      </Provider>
    );
    expect(
      screen.queryByRole("button", { name: /Разделить|Исключить ошибочную запись/ })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/нельзя объединить, разделить или исключить/)).toBeVisible();
    view.unmount();
    await allSettled(editor.editorStageChanged, { scope, params: "edit" });
    const original = receiptToDraft(partialPayment);
    const change = async (value: string) => {
      await allSettled(editor.editDraftChanged, {
        scope,
        params: {
          ...original,
          amount: String(Number(value) + 800),
          allocations: [{ ...original.allocations[0], amount: value }, original.allocations[1]],
        },
      });
    };
    await change("900");
    expect(scope.getState(submit.$canEdit)).toBe(true);
    await change("299.99");
    expect(scope.getState(submit.$canEdit)).toBe(false);
    await allSettled(editor.editDraftChanged, {
      scope,
      params: { ...original, date: "2025-12-06" },
    });
    expect(scope.getState(submit.$canEdit)).toBe(false);
    await allSettled(editor.editDraftChanged, {
      scope,
      params: { ...original, amount: "800", allocations: [original.allocations[1]] },
    });
    expect(scope.getState(submit.$canEdit)).toBe(false);
  });
});
