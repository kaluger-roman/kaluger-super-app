import { ThemeProvider } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { expect, it } from "vitest";

import { theme } from "@shared";

import { LessonsFilters } from "../LessonsFilters";

const renderFilters = () =>
  render(
    <Provider value={fork()}>
      <ThemeProvider theme={theme}>
        <LocalizationProvider dateAdapter={AdapterDateFns}>
          <LessonsFilters />
        </LocalizationProvider>
      </ThemeProvider>
    </Provider>
  );

it("opens the unpaid filter explanation without toggling the filter", async () => {
  renderFilters();
  const filter = screen.getByRole("switch", { name: "Только неоплаченные" });
  const info = screen.getByRole("button", { name: "Как работает фильтр «Только неоплаченные»" });
  await userEvent.click(info);
  expect(filter).not.toBeChecked();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/частично оплаченные уроки/);
});

it("opens the unpaid explanation with keyboard focus and closes it with Escape", async () => {
  renderFilters();
  const user = userEvent.setup();
  const filter = screen.getByRole("switch", { name: "Только неоплаченные" });
  const info = screen.getByRole("button", { name: "Как работает фильтр «Только неоплаченные»" });
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  await user.tab();
  expect(filter).toHaveFocus();
  await user.tab();
  expect(info).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/частично оплаченные уроки/);
  expect(filter).not.toBeChecked();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  expect(filter).not.toBeChecked();
});
