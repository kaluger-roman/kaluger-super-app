import { ThemeProvider } from "@mui/material/styles";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { theme } from "@shared";

import { ServerLinkTraffic } from "../ServerLinkTraffic";

describe("ServerLinkTraffic", () => {
  it("should show measured traffic and channel capacity in both directions", () => {
    render(
      <ThemeProvider theme={theme}>
        <ServerLinkTraffic
          traffic={{
            rxBps: 1_250_000,
            txBps: 800_000,
            rxCapacityBps: 5_000_000,
            txCapacityBps: 7_000_000,
            windowSeconds: 180,
          }}
        />
      </ThemeProvider>
    );
    const section = screen.getByRole("region", { name: "Загрузка сети сервера" });
    expect(within(section).getByText("Среднее за 180 с / ёмкость канала")).toBeInTheDocument();
    expect(within(section).getByText("1,25 Мбит/с / 5 Мбит/с")).toBeInTheDocument();
    expect(within(section).getByText("0,8 Мбит/с / 7 Мбит/с")).toBeInTheDocument();
  });

  it("should indicate that link measurements are unavailable", () => {
    render(
      <ThemeProvider theme={theme}>
        <ServerLinkTraffic traffic={undefined} />
      </ThemeProvider>
    );
    expect(screen.getByText("Нет данных")).toBeInTheDocument();
  });
});
