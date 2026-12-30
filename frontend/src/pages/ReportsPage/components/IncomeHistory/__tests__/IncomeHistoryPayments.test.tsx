import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWatch, fork } from "effector";
import type { Scope } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { lessonModel } from "@entities";
import { paymentReceiptsModel } from "@features";
import { theme, toDateKey } from "@shared";
import type { IncomeHistoryAllocation, IncomeHistoryReceipt } from "@shared";

import { APPLIED_RANGE, makeDay, makeEntry, makeHistory, money } from "./incomeHistory.fixtures";
import { incomeHistoryModel, incomeHistoryReloadModel, statisticsModel } from "../../../model";
import { IncomeHistory } from "../IncomeHistory";

const makeAllocation = (
  overrides: Partial<IncomeHistoryAllocation> = {}
): IncomeHistoryAllocation => ({
  allocationId: "allocation-1",
  refundedAmount: 0,
  isTaxExempt: false,
  taxIndependent: false,
  lessonId: "linked-lesson",
  subject: "MATHEMATICS",
  lessonType: "EGE",
  lessonStartTime: "2026-09-25T14:00:00.000Z",
  lessonEndTime: "2026-09-25T15:00:00.000Z",
  lessonStatus: "COMPLETED",
  price: 1200,
  receivedAmount: 1200,
  tax: null,
  commissionCredit: null,
  ...overrides,
});

const makeReceipt = (overrides: Partial<IncomeHistoryReceipt> = {}): IncomeHistoryReceipt => ({
  kind: "receipt",
  isStandalone: false,
  refunds: [],
  id: "receipt-1",
  revision: "receipt-revision",
  studentId: "anna",
  studentName: "Анна Смирнова",
  student: { name: "Анна Смирнова", archived: false },
  date: "2026-09-20",
  receivedAmount: 1200,
  allocations: [makeAllocation()],
  ...overrides,
});

const renderHistory = (scope: Scope) =>
  render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>
        <LocalizationProvider dateAdapter={AdapterDateFns}>
          <IncomeHistory />
        </LocalizationProvider>
      </ThemeProvider>
    </EffectorProvider>
  );

// Rendering the receipt and merge dialogs can exceed 15s while local checks run in parallel.
describe("IncomeHistory receipt interactions", () => {
  it("should count a receipt once and open only existing lessons from its details", async () => {
    const user = userEvent.setup();
    const receipt = makeReceipt({
      receivedAmount: 3000.01,
      allocations: [
        makeAllocation({ tax: { kind: "TAXED", rate: 4, amount: 48 }, commissionCredit: 100 }),
        makeAllocation({
          allocationId: "deleted-allocation",
          lessonId: null,
          subject: "PHYSICS",
          price: 1800,
          receivedAmount: 1800.01,
          tax: { kind: "EXEMPT" },
          isTaxExempt: true,
          hasPaymentDate: false,
        }),
      ],
    });
    const legacy = makeEntry({ lessonId: "legacy-lesson", receivedAmount: 2000 });
    const history = makeHistory([makeDay("2026-09-20", [legacy, receipt])]);
    const scope = fork({
      values: [[incomeHistoryModel.$incomeHistory, history]],
      handlers: [
        [incomeHistoryReloadModel.openLessonFx, vi.fn()],
        [paymentReceiptsModel.loadReceiptFx, () => receipt],
      ],
    });
    const openedLesson = vi.fn();
    const openedReceipt = vi.fn();
    createWatch({
      unit: incomeHistoryReloadModel.incomeHistoryLessonOpened,
      fn: openedLesson,
      scope,
    });
    createWatch({ unit: paymentReceiptsModel.receiptDialogOpened, fn: openedReceipt, scope });
    renderHistory(scope);

    const day = screen.getByRole("region", { name: /20 сентября/ });
    expect(within(day).getAllByRole("listitem")).toHaveLength(2);
    expect(within(day).getByText("2 поступления")).toBeInTheDocument();

    const receiptRow = within(day).getByRole("button", { name: /Анна Смирнова.*2\s+урока/ });
    expect(receiptRow).toHaveAttribute("aria-expanded", "false");
    expect(within(day).queryByText("Дата оплаты не указана")).not.toBeInTheDocument();
    await user.click(receiptRow);

    expect(receiptRow).toHaveAttribute("aria-expanded", "true");
    expect(within(day).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByTestId("income-history-total")).toHaveTextContent(money(5000.01, true));
    expect(within(day).getByText("Урок удалён")).toBeInTheDocument();
    expect(within(day).getByText("Дата оплаты не указана")).toBeVisible();
    expect(within(day).queryByRole("button", { name: /Физика/ })).toBeNull();
    expect(within(day).getByRole("img", { name: /Зачтено в счёт комиссии/ })).toBeInTheDocument();

    await user.click(within(day).getByRole("button", { name: /^Математика/ }));
    await user.click(within(day).getByRole("button", { name: "Детали поступления" }));
    expect(openedLesson).toHaveBeenCalledWith("linked-lesson");
    expect(openedReceipt).toHaveBeenCalledWith("receipt-1");

    await user.click(within(day).getByRole("button", { name: /Анна Смирнова.*Математика/ }));
    expect(openedLesson).toHaveBeenCalledWith("legacy-lesson");
  });

  it("marks the inferred date of a deleted trial lesson in its collapsed receipt", async () => {
    const user = userEvent.setup();
    const receipt = makeReceipt({
      studentId: null,
      studentName: "Пётр",
      student: null,
      allocations: [makeAllocation({ lessonId: null, hasPaymentDate: false })],
    });
    const history = makeHistory([makeDay("2026-09-20", [receipt])]);
    const scope = fork({ values: [[incomeHistoryModel.$incomeHistory, history]] });
    renderHistory(scope);

    const row = screen.getByRole("button", { name: /^Пётр/ });
    expect(within(row).getByText("Дата оплаты не указана")).toBeVisible();
    await user.click(row);

    expect(screen.getByText("Урок удалён")).toBeVisible();
    expect(screen.getAllByText("Дата оплаты не указана")).toHaveLength(1);
  });

  it("shows a missing date for a saved payment in the merge preview", () => {
    const legacy = makeEntry({ hasPaymentDate: false, paymentDate: null });
    const receipt = makeReceipt({
      allocations: [makeAllocation({ lessonId: null, hasPaymentDate: false })],
    });
    const history = makeHistory([makeDay("2026-09-20", [legacy, receipt])]);
    const scope = fork({
      values: [
        [incomeHistoryModel.$incomeHistory, history],
        [incomeHistoryModel.$historyRange, APPLIED_RANGE],
      ],
    });
    renderHistory(scope);

    fireEvent.click(screen.getByRole("button", { name: "Объединить оплаты" }));
    const rows = screen.getAllByRole("checkbox", { name: /^Выбрать Анна Смирнова/ });
    expect(rows).toHaveLength(2);
    rows.forEach((row) => fireEvent.click(row));
    fireEvent.click(screen.getByRole("button", { name: "К объединению" }));

    const dialog = screen.getByRole("dialog", { name: "Объединить оплаты" });
    expect(within(dialog).getAllByText("Дата оплаты не указана")).toHaveLength(2);
    expect(
      within(dialog).queryByRole("checkbox", { name: /Без налога за/ })
    ).not.toBeInTheDocument();
  });

  it("keeps independent receipts for the same lesson separate in the merge selection", () => {
    const first = makeReceipt({
      receivedAmount: 200,
      allocations: [makeAllocation({ receivedAmount: 200 })],
    });
    const second = makeReceipt({
      id: "receipt-2",
      receivedAmount: 800,
      allocations: [makeAllocation({ allocationId: "allocation-2", receivedAmount: 800 })],
    });
    const history = makeHistory([makeDay("2026-09-20", [first, second])]);
    const scope = fork({
      values: [[incomeHistoryModel.$incomeHistory, history]],
    });
    renderHistory(scope);

    fireEvent.click(screen.getByRole("button", { name: "Объединить оплаты" }));
    const firstPayment = screen.getByRole("checkbox", { name: /Выбрать Анна Смирнова, 200/ });
    const secondPayment = screen.getByRole("checkbox", { name: /Выбрать Анна Смирнова, 800/ });
    fireEvent.click(firstPayment);
    expect(firstPayment).toBeChecked();
    expect(secondPayment).toBeDisabled();
    expect(screen.getByText("За этот урок уже выбрано поступление")).toBeVisible();
    expect(screen.getByRole("button", { name: "К объединению" })).toBeDisabled();
    fireEvent.click(firstPayment);
    expect(secondPayment).toBeEnabled();
  });

  it("shows a receipt share as part of the lesson payment without a misleading whole-lesson mismatch", async () => {
    const user = userEvent.setup();
    const receipt = makeReceipt({
      receivedAmount: 200,
      allocations: [
        makeAllocation({
          price: 1000,
          receivedAmount: 200,
          lessonPaymentCount: 2,
          tax: { kind: "EXEMPT" },
          isTaxExempt: true,
          taxIndependent: true,
        }),
      ],
    });
    const history = makeHistory([makeDay("2026-09-20", [receipt])]);
    const scope = fork({ values: [[incomeHistoryModel.$incomeHistory, history]] });
    renderHistory(scope);
    await user.click(screen.getByRole("button", { name: /Анна Смирнова.*200/ }));
    expect(screen.getByText("Доля оплаты", { exact: true })).toBeVisible();
    expect(screen.queryByRole("img", { name: /^Получено 200/ })).not.toBeInTheDocument();
  });

  it("should merge selected payments across pages and retain the same request on retry", async () => {
    const legacy = makeEntry({
      lessonId: "legacy-lesson",
      hasPaymentDate: false,
      paymentDate: null,
      receivedAmount: 1800,
    });
    const otherStudent = makeEntry({
      lessonId: "other-lesson",
      studentId: "other-student",
      student: { name: "Михаил Петров", archived: false },
    });
    const receipt = makeReceipt();
    const firstPage = makeHistory([makeDay("2026-09-25", [legacy, otherStudent])], {
      nextCursor: "2026-09-25",
      remainingCount: 1,
    });
    const secondPage = makeHistory([makeDay("2026-09-20", [receipt])]);
    const merge = vi
      .fn()
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({
        receiptId: "merged-receipt",
        affectedLessonIds: ["legacy-lesson", "linked-lesson"],
      });
    const reloadUpcoming = vi.fn(() => ({
      lessons: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    }));
    const scope = fork({
      values: [
        [incomeHistoryModel.$incomeHistory, firstPage],
        [incomeHistoryModel.$historyRange, APPLIED_RANGE],
        [statisticsModel.$appliedRange, APPLIED_RANGE],
      ],
      handlers: [
        [incomeHistoryModel.loadNextPageFx, () => secondPage],
        [paymentReceiptsModel.mergeReceiptsFx, merge],
        [lessonModel.loadUpcomingLessonsFx, reloadUpcoming],
      ],
    });
    renderHistory(scope);

    fireEvent.click(screen.getByRole("button", { name: "Объединить оплаты" }));
    const legacyCheckbox = screen.getByRole("checkbox", { name: /^Выбрать Анна Смирнова/ });
    fireEvent.click(legacyCheckbox);
    expect(screen.getByRole("checkbox", { name: /^Выбрать Михаил Петров/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "К объединению" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /Показать ещё/ }));
    const secondDay = await screen.findByRole("region", { name: /20 сентября/ });
    expect(legacyCheckbox).toBeChecked();
    fireEvent.click(within(secondDay).getByRole("checkbox", { name: /^Выбрать Анна Смирнова/ }));
    fireEvent.click(screen.getByRole("button", { name: "К объединению" }));

    const dialog = screen.getByRole("dialog", { name: "Объединить оплаты" });
    expect(within(dialog).getByText("Дата оплаты не указана")).toBeInTheDocument();
    const confirm = within(dialog).getByRole("button", { name: "Объединить оплаты" });
    expect(confirm).toBeDisabled();
    const form = within(dialog);
    const user = userEvent.setup();
    await user.click(form.getByRole("button", { name: /choose date/i }));
    await user.click(within(screen.getByRole("grid")).getByText("23", { selector: "button" }));
    const now = new Date();
    const receiptDate = toDateKey(new Date(now.getFullYear(), now.getMonth(), 23));
    fireEvent.change(form.getByRole("textbox", { name: "Получено" }), {
      target: { value: "3000,01" },
    });
    expect(confirm).toBeDisabled();
    fireEvent.change(form.getAllByRole("textbox", { name: /^Зачтено за/ })[1], {
      target: { value: "1200,01" },
    });
    expect(confirm).toBeEnabled();

    fireEvent.click(confirm);
    expect(await within(dialog).findByText("Не удалось объединить оплаты")).toBeInTheDocument();
    const expected = {
      requestId: expect.any(String),
      date: receiptDate,
      amountKopecks: 300001,
      sources: [
        { kind: "single", id: legacy.id, revision: legacy.revision, amountKopecks: 180000 },
        { kind: "receipt", id: receipt.id, revision: receipt.revision, amountKopecks: 120001 },
      ],
    };
    expect(merge).toHaveBeenCalledWith(expected);

    fireEvent.click(confirm);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Объединить оплаты" })).toBeNull();
    });
    expect(merge).toHaveBeenCalledTimes(2);
    expect(reloadUpcoming).toHaveBeenCalledTimes(1);
    expect(merge.mock.calls[0][0]).toEqual(merge.mock.calls[1][0]);
  });
}, 30_000);
