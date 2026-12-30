import { ThemeProvider } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, createWatch, fork } from "effector";
import type { Scope } from "effector";
import { Provider } from "effector-react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { paymentReceiptsModel, paymentRefundsModel, refundDraftModel } from "@features";
import type { IncomeHistory as History, IncomeHistoryRefund, PaymentReceipt } from "@shared";
import { theme } from "@shared";

import { APPLIED_RANGE, makeDay, makeEntry, makeHistory, money } from "./incomeHistory.fixtures";
import { server } from "../../../../../__tests__/mocks/server";
import { incomeHistoryModel, incomeHistoryReloadModel, statisticsModel } from "../../../model";
import { makeStatistics } from "../../../model/__tests__/statistics.fixtures";
import { IncomeHistory } from "../IncomeHistory";

const refund: IncomeHistoryRefund = {
  kind: "refund",
  id: "return-1",
  receiptId: "receipt-august",
  studentId: "anna",
  studentName: "Анна Смирнова",
  date: "2026-09-25",
  amount: 300.01,
};

const receipt: PaymentReceipt = {
  kind: "receipt",
  id: refund.receiptId,
  revision: "after-refund",
  date: "2026-08-31",
  studentId: refund.studentId,
  student: makeEntry().student,
  studentName: refund.studentName,
  receivedAmount: 2000,
  isStandalone: true,
  allocations: [
    {
      ...makeEntry(),
      allocationId: "part",
      refundedAmount: 300.01,
      isTaxExempt: false,
      taxIndependent: false,
    },
  ],
  refunds: [
    {
      id: refund.id,
      date: refund.date,
      amount: refund.amount,
      allocations: [{ allocationId: "part", amount: refund.amount }],
    },
  ],
};

const onlyRefund: History = {
  summary: { ...makeHistory([]).summary, refundCount: 1, refundTotal: 300.01, netTotal: -300.01 },
  days: [{ date: refund.date, total: -300.01, taxTotal: null, entries: [refund] }],
  page: { nextCursor: null, remainingCount: 0 },
};

const renderHistory = (scope: Scope) =>
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <IncomeHistory />
      </ThemeProvider>
    </Provider>
  );

const groupedPayment = (firstReturned: number, secondReturned: number): PaymentReceipt => {
  const allocations = [
    {
      ...makeEntry({ lessonId: "lesson-1", receivedAmount: 1800, price: 1800 }),
      allocationId: "first",
      refundedAmount: firstReturned,
      isTaxExempt: false,
      taxIndependent: false,
    },
    {
      ...makeEntry({ lessonId: "lesson-2", receivedAmount: 1800, price: 1800 }),
      allocationId: "second",
      refundedAmount: secondReturned,
      isTaxExempt: false,
      taxIndependent: false,
    },
  ];
  const returned = firstReturned + secondReturned;
  return {
    ...receipt,
    id: "grouped-payment",
    isStandalone: false,
    receivedAmount: 3600,
    allocations,
    refunds: returned
      ? [
          {
            id: "group-refund",
            date: refund.date,
            amount: returned,
            allocations: allocations
              .filter(({ refundedAmount }) => refundedAmount > 0)
              .map(({ allocationId, refundedAmount }) => ({
                allocationId,
                amount: refundedAmount,
              })),
          },
        ]
      : [],
  };
};

describe("Refunds in income history", () => {
  it.each([
    { firstReturned: 0, available: "3600", shares: ["1800", "1800"] },
    { firstReturned: 500, available: "3100", shares: ["1300", "1800"] },
  ])(
    "opens a refund for the collapsed group with $available ₽ remaining",
    async ({ firstReturned, available, shares }) => {
      const grouped = groupedPayment(firstReturned, 0);
      const scope = fork({
        values: [
          [incomeHistoryModel.$incomeHistory, makeHistory([makeDay(grouped.date, [grouped])])],
        ],
      });
      renderHistory(scope);
      const row = within(screen.getByRole("listitem"));
      const header = row.getByRole("button", { name: /Анна Смирнова.*2\s+урока/ });
      expect(header).toHaveAttribute("aria-expanded", "false");

      await userEvent.click(row.getByRole("button", { name: /^Возврат$/ }));
      expect(scope.getState(paymentRefundsModel.$target)).toEqual({
        kind: "receipt",
        id: grouped.id,
        location: "history",
      });
      expect(scope.getState(refundDraftModel.$draft)).toMatchObject({
        amount: available,
        shares,
        distribute: true,
      });
      expect(header).toHaveAttribute("aria-expanded", "false");
      await allSettled(paymentRefundsModel.refundClosed, { scope });

      await userEvent.click(header);
      expect(header).toHaveAttribute("aria-expanded", "true");
      expect(row.getByRole("button", { name: "Детали поступления" })).toBeVisible();
      expect(row.getByRole("button", { name: /^Возврат$/ })).toBeVisible();
    }
  );

  it("hides refunds for an exhausted group both collapsed and expanded", async () => {
    const grouped = groupedPayment(1800, 1800);
    const scope = fork({
      values: [
        [incomeHistoryModel.$incomeHistory, makeHistory([makeDay(grouped.date, [grouped])])],
      ],
    });
    renderHistory(scope);
    const row = within(screen.getByRole("listitem"));
    const header = row.getByRole("button", { name: /Анна Смирнова.*2\s+урока/ });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(row.queryByRole("button", { name: /^Возврат$/ })).not.toBeInTheDocument();
    expect(row.getByText(/Остаток/)).toHaveTextContent(/Остаток\s*0\s*₽/);
    await userEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(row.queryByRole("button", { name: /^Возврат$/ })).not.toBeInTheDocument();
    expect(row.getByRole("button", { name: "Детали поступления" })).toBeVisible();
  });

  it("keeps refund actions out of receipt merge selection", async () => {
    const grouped = groupedPayment(0, 0);
    const single = makeEntry({ lessonId: "other-lesson" });
    const history = makeHistory([makeDay(grouped.date, [grouped, single])]);
    const scope = fork({ values: [[incomeHistoryModel.$incomeHistory, history]] });
    renderHistory(scope);
    expect(screen.getAllByRole("button", { name: /^Возврат$/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Объединить оплаты" }));
    expect(screen.queryAllByRole("button", { name: /^Возврат$/ })).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Отмена" }));
    expect(screen.getAllByRole("button", { name: /^Возврат$/ })).toHaveLength(2);
  });

  it("counts a refund-only day and requests its original receipt outside the applied period", async () => {
    const scope = fork({
      values: [
        [incomeHistoryModel.$incomeHistory, onlyRefund],
        [statisticsModel.$appliedRange, APPLIED_RANGE],
      ],
    });
    const details = vi.fn();
    const requested = vi.fn();
    createWatch({ unit: paymentRefundsModel.refundDetailsOpened, scope, fn: details });
    server.use(
      http.get("*/api/payment-receipts/receipt-august", () => {
        requested();
        return HttpResponse.json(receipt);
      })
    );
    renderHistory(scope);
    const group = within(screen.getByRole("group", { name: "Итог за период" }));
    expect(group.getByText("0 поступлений")).toBeInTheDocument();
    expect(group.getByText("1 возврат")).toBeInTheDocument();
    expect(group.getByText("300,01 ₽")).toBeInTheDocument();
    expect(group.getByText("−300,01 ₽")).toBeInTheDocument();
    const day = within(screen.getByLabelText(/25 сентября/));
    expect(day.getByText("1 возврат")).toBeInTheDocument();
    expect(day.getAllByText("−300,01 ₽")).toHaveLength(2);
    await userEvent.click(day.getByRole("button", { name: /^Возврат Анна Смирнова −300,01\s₽$/ }));
    await allSettled(scope);
    expect(details).toHaveBeenCalledWith({ receiptId: receipt.id, refundId: refund.id });
    expect(requested).toHaveBeenCalledTimes(1);
  });

  it("shows a refund confirmation in history after the original payment was merged", async () => {
    const first = makeEntry();
    const second = makeEntry({ lessonId: "lesson-2" });
    const grouped: PaymentReceipt = {
      ...receipt,
      id: "new-group",
      revision: "group-revision",
      date: "2026-09-25",
      isStandalone: false,
      receivedAmount: 4000,
      allocations: [
        {
          ...first,
          allocationId: "a",
          refundedAmount: 0,
          isTaxExempt: false,
          taxIndependent: false,
        },
        {
          ...second,
          allocationId: "b",
          refundedAmount: 0,
          isTaxExempt: false,
          taxIndependent: false,
        },
      ],
      refunds: [],
    };
    const save = vi
      .fn()
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: "Данные изменились" } },
      })
      .mockResolvedValueOnce({
        receiptId: grouped.id,
        affectedLessonIds: [first.lessonId, second.lessonId],
      });
    const scope = fork({
      values: [
        [
          incomeHistoryModel.$incomeHistory,
          makeHistory([{ date: grouped.date, total: 4000, taxTotal: null, entries: [grouped] }]),
        ],
      ],
      handlers: [
        ...lessonListLoadHandlers(),
        [refundDraftModel.createRefundFx, save],
        [paymentRefundsModel.loadRefundSourceFx, () => grouped],
      ],
    });
    await allSettled(paymentRefundsModel.refundFormOpened, {
      scope,
      params: { location: "history", payment: first },
    });
    await allSettled(refundDraftModel.refundSubmitted, { scope, params: "first" });
    await allSettled(refundDraftModel.refundSubmitted, { scope, params: "second" });
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: grouped.id,
        expectedRevision: grouped.revision,
        amountKopecks: 400000,
      })
    );
    renderHistory(scope);
    expect(screen.getByText(/Записан возврат 4\s000\s₽ от/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Закрыть подтверждение возврата" }));
    expect(screen.queryByText(/Записан возврат/)).not.toBeInTheDocument();
  });

  it("preserves row order, opens the original lesson and keeps refunds out of merge selection", async () => {
    const samePeriod = { ...receipt, date: "2026-09-04" };
    const history: History = {
      ...onlyRefund,
      summary: { ...onlyRefund.summary, count: 2, total: 4000, netTotal: 3699.99 },
      days: [
        {
          ...onlyRefund.days[0],
          total: 1699.99,
          entries: [makeEntry({ lessonId: "lesson-2" }), refund],
        },
        { date: samePeriod.date, total: 2000, taxTotal: null, entries: [samePeriod] },
      ],
    };
    const opened = vi.fn();
    const scope = fork({
      values: [[incomeHistoryModel.$incomeHistory, history]],
      handlers: [
        [incomeHistoryReloadModel.openLessonFx, () => new Promise<never>(() => undefined)],
      ],
    });
    createWatch({ unit: incomeHistoryReloadModel.incomeHistoryLessonOpened, scope, fn: opened });
    renderHistory(scope);
    const day = within(screen.getByLabelText(/25 сентября/));
    expect(day.getByText("1 поступление")).toBeInTheDocument();
    expect(day.getByText(money(1699.99, true))).toBeInTheDocument();
    const [paymentRow, refundRow] = day.getAllByRole("listitem");
    expect(paymentRow).toHaveTextContent("+2 000 ₽");
    expect(refundRow).toHaveTextContent("−300,01 ₽");
    const earlier = within(screen.getByLabelText(/4 сентября/));
    await userEvent.click(earlier.getByRole("button", { name: /Анна Смирнова/ }));
    expect(opened).toHaveBeenCalledWith("lesson-1");
    await userEvent.click(screen.getByRole("button", { name: "Объединить оплаты" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(day.getByRole("checkbox")).toBeEnabled();
    expect(earlier.getByRole("checkbox")).toBeDisabled();
    expect(earlier.getByText("У оплаты есть возврат")).toBeInTheDocument();
  });

  it("loads an older refund and keeps the loaded depth when a correction refreshes both reports", async () => {
    const summary = {
      ...onlyRefund.summary,
      refundCount: 2,
      refundTotal: 350.01,
      netTotal: -350.01,
    };
    const older = { ...refund, id: "older", amount: 50, date: "2026-09-02" };
    const first = { ...onlyRefund, summary, page: { nextCursor: refund.date, remainingCount: 1 } };
    const page = {
      ...onlyRefund,
      summary,
      days: [{ date: older.date, taxTotal: null, total: -50, entries: [older] }],
    };
    const loadMore = vi.fn(() => page);
    const reload = vi.fn(() => onlyRefund).mockReturnValueOnce(first);
    const refresh = vi.fn(() =>
      makeStatistics({
        refundsInRangeSum: 300.01,
        refundsInRangeCount: 1,
        netPaymentsInRangeSum: -300.01,
      })
    );
    const scope = fork({
      values: [
        [statisticsModel.$startDate, new Date(APPLIED_RANGE.startDate)],
        [statisticsModel.$endDate, new Date(APPLIED_RANGE.endDate)],
      ],
      handlers: [
        ...lessonListLoadHandlers(),
        [incomeHistoryModel.loadNextPageFx, loadMore],
        [incomeHistoryModel.loadIncomeHistoryFx, reload],
        [statisticsModel.loadStatisticsFx, refresh],
      ],
    });
    await allSettled(statisticsModel.ReportsPageGate.open, { scope, params: {} });
    const view = renderHistory(scope);
    expect(screen.getByText("−350,01 ₽")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Показать ещё (осталось 1)" }));
    expect(
      await screen.findByRole("button", { name: /^Возврат Анна Смирнова −50\s₽$/ })
    ).toBeInTheDocument();
    expect(loadMore).toHaveBeenCalledWith(expect.objectContaining({ before: refund.date }));
    expect(screen.queryByRole("button", { name: /Показать ещё/ })).toBeNull();
    view.unmount();
    await allSettled(paymentReceiptsModel.receiptMutationSucceeded, {
      scope,
      params: { affectedLessonIds: [] },
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenLastCalledWith(
      expect.objectContaining({ ...APPLIED_RANGE, through: older.date })
    );
    expect(refresh).toHaveBeenLastCalledWith(expect.objectContaining({ range: APPLIED_RANGE }));
    expect(scope.getState(incomeHistoryModel.$incomeHistory)).toEqual(onlyRefund);
    expect(scope.getState(statisticsModel.$statistics)?.refundsInRangeSum).toBe(300.01);
  });
});
