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
});
