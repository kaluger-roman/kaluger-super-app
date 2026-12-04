import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { allSettled, fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { theme } from "@shared";

import { studentTaxRuleModel as model } from "../../../models";
import { confirmed, preview, student } from "../../../models/__tests__/studentTaxRule.fixtures";
import { StudentTaxRuleDialog } from "../StudentTaxRuleDialog";

describe("StudentTaxRuleDialog", () => {
  it("opens with application off, counts a full group, and discards selection on cancel", async () => {
    const getPreview = vi.fn(async () => preview);
    const save = vi.fn(async () => confirmed);
    const scope = fork({
      handlers: [
        [model.loadTaxRulePreviewFx, getPreview],
        [model.confirmTaxRuleFx, save],
      ],
    });
    await allSettled(model.ruleChangeRequested, {
      scope,
      params: { student, newRule: "withoutTax" },
    });
    render(
      <Provider value={scope}>
        <ThemeProvider theme={theme}>
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <StudentTaxRuleDialog studentId={student.id} />
          </LocalizationProvider>
        </ThemeProvider>
      </Provider>
    );

    const dialog = within(screen.getByRole("dialog", { name: "Изменить налоговый режим?" }));
    const apply = dialog.getByRole("switch", { name: "Применить к существующим урокам" });
    expect(apply).not.toBeChecked();
    expect(dialog.queryByRole("tab", { name: "Прошедшие" })).not.toBeInTheDocument();
    fireEvent.click(apply);

    expect(await dialog.findByText("Показано 10 из 17")).toBeInTheDocument();
    expect(dialog.getByRole("checkbox", { name: /Режим урока выбран вручную/ })).toBeDisabled();
    const allPast = within(dialog.getByRole("tabpanel", { name: "Прошедшие" })).getByRole(
      "checkbox",
      { name: "Все даты" }
    );
    fireEvent.click(dialog.getByRole("checkbox", { name: /15 ноября/ }));
    expect(allPast).toHaveAttribute("aria-checked", "mixed");
    fireEvent.click(allPast);

    expect(dialog.getByLabelText("Итог применения")).toHaveTextContent(/15.*15.*0/);
    expect(dialog.getByRole("button", { name: "Сохранить и применить" })).toBeEnabled();

    fireEvent.click(dialog.getByRole("button", { name: "Отмена" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Изменить налоговый режим?" })
      ).not.toBeInTheDocument()
    );
    expect(save).not.toHaveBeenCalled();
  });
});
