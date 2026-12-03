/* eslint-disable import/order */
import { ThemeProvider } from "@mui/material";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { describe, it, expect, vi } from "vitest";

import { notificationsModel } from "@entities";
import { CallNotificationsCard, callNotificationsModel } from "@features/callNotifications";
import { theme } from "@shared";

import { appInitModel } from "../../../model";
import { InstallPrompt } from "../InstallPrompt";

vi.mock("@shared", async () => {
  const actual = await vi.importActual("@shared");
  return { ...actual };
});

const renderWithProviders = (ui: React.ReactElement, scope: ReturnType<typeof fork>) =>
  render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>{ui}</ThemeProvider>
    </EffectorProvider>
  );

describe("InstallPrompt", () => {
  it("should render nothing when no prompt available and not iOS", () => {
    const scope = fork({
      values: [
        [appInitModel.$showInstallBanner, false],
        [appInitModel.$installPrompt, null],
        [appInitModel.$showIosInstallHint, false],
      ],
    });

    const { container } = renderWithProviders(<InstallPrompt />, scope);
    expect(container.innerHTML).toBe("");
  });

  it("should offer both installation and dismissal in Chrome and run the native prompt", async () => {
    const user = userEvent.setup();
    const mockPrompt = {
      prompt: vi.fn(),
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    };

    const scope = fork({
      values: [
        [appInitModel.$showInstallBanner, true],
        [appInitModel.$installPrompt, mockPrompt],
        [appInitModel.$showIosInstallHint, false],
      ],
    });

    renderWithProviders(<InstallPrompt />, scope);

    const banner = screen.getByRole("status");
    expect(within(banner).getByText("Установите приложение")).toBeInTheDocument();
    expect(
      within(banner).getByText("Для быстрого доступа и push-уведомлений.")
    ).toBeInTheDocument();
    expect(within(banner).getByRole("button", { name: "Закрыть плашку установки" })).toBeEnabled();

    await user.click(within(banner).getByRole("button", { name: "Установить" }));

    expect(mockPrompt.prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("should show iOS install hint", () => {
    const scope = fork({
      values: [
        [appInitModel.$showInstallBanner, false],
        [appInitModel.$installPrompt, null],
        [appInitModel.$showIosInstallHint, true],
      ],
    });

    renderWithProviders(<InstallPrompt />, scope);

    const banner = screen.getByRole("status");
    expect(within(banner).getByText("Установите приложение")).toBeInTheDocument();
    expect(within(banner).getByText("Для push-уведомлений.")).toBeInTheDocument();
    expect(
      within(banner).getByText("Нажмите «Поделиться», затем «На экран Домой».")
    ).toBeInTheDocument();
    expect(within(banner).queryByRole("button", { name: "Установить" })).not.toBeInTheDocument();
  });

  it("should dismiss iOS hint on close", async () => {
    const user = userEvent.setup();

    const scope = fork({
      values: [
        [appInitModel.$showInstallBanner, false],
        [appInitModel.$installPrompt, null],
        [appInitModel.$showIosInstallHint, true],
      ],
    });

    renderWithProviders(<InstallPrompt />, scope);

    const closeButton = screen.getByRole("button", { name: "Закрыть плашку установки" });
    await user.click(closeButton);

    expect(scope.getState(appInitModel.$showIosInstallHint)).toBe(false);
  });

  it("should dismiss Chrome banner on close", async () => {
    const user = userEvent.setup();
    const mockPrompt = {
      prompt: vi.fn(),
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    };

    const scope = fork({
      values: [
        [appInitModel.$showInstallBanner, true],
        [appInitModel.$installPrompt, mockPrompt],
        [appInitModel.$showIosInstallHint, false],
      ],
    });

    renderWithProviders(<InstallPrompt />, scope);

    await user.click(screen.getByRole("button", { name: "Закрыть плашку установки" }));

    expect(mockPrompt.prompt).not.toHaveBeenCalled();
    expect(scope.getState(appInitModel.$showInstallBanner)).toBe(false);
  });

  it("should update $showIosInstallHint on iosInstallHintDismissed", async () => {
    const scope = fork({
      values: [[appInitModel.$showIosInstallHint, true]],
    });

    await allSettled(appInitModel.iosInstallHintDismissed, { scope });
    expect(scope.getState(appInitModel.$showIosInstallHint)).toBe(false);
  });

  describe("in the student cabinet on an iPhone in Safari", () => {
    const cabinetScope = () =>
      fork({
        values: [
          [appInitModel.$showInstallBanner, false],
          [appInitModel.$installPrompt, null],
          [appInitModel.$showIosInstallHint, true],
          [notificationsModel.$vapidKey, "key"],
          [callNotificationsModel.$isVapidKeyLoaded, true],
          [
            callNotificationsModel.$environment,
            { isIos: true, standalone: false, pushSupported: false, permission: "default" },
          ],
          [callNotificationsModel.$isInviteDismissed, false],
        ],
      });

    const renderCabinet = (scope: ReturnType<typeof fork>) =>
      renderWithProviders(
        <>
          <CallNotificationsCard />
          <InstallPrompt />
        </>,
        scope
      );

    it("should leave the install instruction to the call notifications card", () => {
      renderCabinet(cabinetScope());

      expect(screen.getByText(/уведомления приходят только в приложение/)).toBeInTheDocument();
      expect(screen.queryByText("Для push-уведомлений.")).not.toBeInTheDocument();
    });

    it("should bring the install banner back once the student closes the card", async () => {
      const user = userEvent.setup();
      renderCabinet(cabinetScope());

      await user.click(screen.getByRole("button", { name: "Скрыть" }));

      expect(
        screen.queryByText(/уведомления приходят только в приложение/)
      ).not.toBeInTheDocument();
      expect(screen.getByText("Для push-уведомлений.")).toBeInTheDocument();
    });
  });
});
