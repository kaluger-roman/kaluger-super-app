import { ThemeProvider } from "@mui/material";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { theme } from "@shared";
import type { TaxRulePreviewPayment } from "@shared";

import { lesson } from "../../../../models/__tests__/studentTaxRule.fixtures";
import { LessonTaxApplyRow } from "../LessonTaxApplyRow";

const receipt = {
  kind: "receipt",
  receiptId: "receipt-1",
  receivedAmount: 1000,
  paymentDate: "2026-11-11T12:00:00Z",
} as const;

const cases: { payment: TaxRulePreviewPayment; title: string }[] = [
  { payment: { ...receipt, isStandalone: true }, title: "Уже оплачен" },
  { payment: { ...receipt, isStandalone: false }, title: "Доля общего перевода" },
  { payment: receipt, title: "Доля общего перевода" },
  { payment: { kind: "single", receivedAmount: 1000, paymentDate: null }, title: "Уже оплачен" },
  {
    payment: {
      kind: "receipts",
      receivedAmount: 1000,
      receipts: [
        { ...receipt, receivedAmount: 200, taxIndependent: true },
        { ...receipt, receiptId: "receipt-2", receivedAmount: 800, taxIndependent: true },
      ],
    },
    title: "Несколько поступлений",
  },
];

describe("LessonTaxApplyRow payment label", () => {
  it.each(cases)("shows $title for $payment", ({ payment, title }) => {
    render(
      <ThemeProvider theme={theme}>
        <LessonTaxApplyRow
          entry={{ ...lesson(1, { payment }), canSelect: true }}
          targetMode="withoutTax"
          checked={false}
          disabled={false}
          onToggle={vi.fn()}
        />
      </ThemeProvider>
    );
    expect(screen.getByTitle(title)).toHaveTextContent(/^1 000 ₽$/);
  });

  it("explains that independent receipt tax flags are retained when changing the lesson rule", () => {
    render(
      <ThemeProvider theme={theme}>
        <LessonTaxApplyRow
          entry={{
            ...lesson(1, { payment: { ...receipt, taxIndependent: true } }),
            canSelect: true,
          }}
          targetMode="withoutTax"
          checked={false}
          disabled={false}
          onToggle={vi.fn()}
        />
      </ThemeProvider>
    );
    expect(screen.getByText("Отдельные налоговые отметки оплат сохранятся")).toBeVisible();
  });
});
