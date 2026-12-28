import { ThemeProvider } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect } from "vitest";

import { theme } from "@shared";
import type { Statistics } from "@shared";

import { IncomeHistorySummary } from "../../IncomeHistory/components/IncomeHistorySummary";
import { FinancialStatistics } from "../FinancialStatistics";

const statistics: Statistics = {
  completedLessons: 1,
  totalLessons: 1,
  cancelledLessons: 0,
  upcomingLessons: 0,
  earnings: -200.01,
  averageLessonPrice: 700,
  prepaidIncome: 123.45,
  unpaidDebtSum: 50,
  paymentsInRangeSum: 2000,
  paymentsInRangeCount: 2,
  refundsInRangeSum: 2100.01,
  refundsInRangeCount: 3,
  netPaymentsInRangeSum: -100.01,
  lastMonthEarnings: 2000,
  lostEarnings: 0,
  taxAmount: 28,
  taxExemptIncome: 1000,
  taxBreakdown: [{ rate: 4, earnings: 700, tax: 28 }],
};

const summary = {
  count: 2,
  total: 2000,
  refundCount: 3,
  refundTotal: 2100.01,
  netTotal: -100.01,
  taxTotal: 28,
  taxExemptTotal: 1000,
  commissionTotal: null,
};

const renderWithTheme = (ui: React.ReactElement) =>
  render(<ThemeProvider theme={theme}>{ui}</ThemeProvider>);

describe("Refunds in financial statistics", () => {
  it("uses the supplied period totals and keeps past lessons out of the average", () => {
    renderWithTheme(<FinancialStatistics statistics={statistics} />);
    expect(screen.getByTestId("earnings")).toHaveTextContent(/^−200,01 ₽$/);
    expect(screen.getByTestId("payments-in-range")).toHaveTextContent("2 000 ₽");
    const refunds = within(screen.getByRole("group", { name: "Возвраты" }));
    expect(refunds.getByText("2 100,01 ₽", { exact: true })).toBeInTheDocument();
    expect(refunds.getByText("3 возврата за период")).toBeInTheDocument();
    const net = within(screen.getByRole("group", { name: "После возвратов" }));
    expect(net.getByText("−100,01 ₽", { exact: true })).toBeInTheDocument();
    const average = within(screen.getByRole("group", { name: "Средний урок" }));
    expect(average.getByText("700 ₽", { exact: true })).toBeInTheDocument();
    expect(screen.getByTestId("prepaid-income")).toHaveTextContent(/^123,45 ₽$/);
    const potential = within(screen.getByRole("group", { name: "Потенциальный доход за период" }));
    expect(potential.getByText("−150,01 ₽", { exact: true })).toBeInTheDocument();
  });

  it("explains the retained tax base and keeps exempt income gross in both reports", async () => {
    renderWithTheme(
      <>
        <FinancialStatistics statistics={statistics} />
        <IncomeHistorySummary summary={summary} />
      </>
    );
    expect(screen.getByTestId("tax-amount")).toHaveTextContent("28 ₽");
    const period = within(screen.getByRole("group", { name: "Итог за период" }));
    expect(period.getByText("28 ₽")).toBeInTheDocument();
    expect(period.getByText("с остатка оплат")).toBeInTheDocument();
    expect(period.getByText("1 000 ₽")).toBeInTheDocument();
    expect(period.getByText("до возвратов")).toBeInTheDocument();
    await userEvent.hover(screen.getByRole("button", { name: "Подробности расчёта налога" }));
    const tooltip = within(await screen.findByRole("tooltip"));
    expect(tooltip.getByText("4% × 700 ₽ = 28 ₽")).toBeInTheDocument();
    expect(tooltip.getByText("Не облагается налогом: 1 000 ₽")).toBeInTheDocument();
    expect(tooltip.getByText(/Сумма до возвратов/)).toBeInTheDocument();
  });

  it("hides both tax breakdowns when accounting is off without hiding the refunds", () => {
    renderWithTheme(
      <>
        <FinancialStatistics
          statistics={{ ...statistics, taxAmount: null, taxBreakdown: null, taxExemptIncome: null }}
        />
        <IncomeHistorySummary summary={{ ...summary, taxTotal: null, taxExemptTotal: null }} />
      </>
    );
    expect(screen.queryByTestId("tax-amount")).toBeNull();
    expect(screen.queryByText(/налог/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Подробности расчёта налога" })).toBeNull();
    expect(screen.getAllByText("2 100,01 ₽")).toHaveLength(2);
  });
});
