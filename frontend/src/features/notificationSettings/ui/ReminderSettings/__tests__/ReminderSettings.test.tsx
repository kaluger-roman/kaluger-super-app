import { ThemeProvider } from "@mui/material";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { describe, it, expect, vi } from "vitest";

import { notificationsModel } from "@entities";
import { theme } from "@shared";
import type { ReminderSettingsResponse } from "@shared";

import { ReminderSettings } from "../ReminderSettings";

const activeReminders: ReminderSettingsResponse = {
  enabled: true,
  intervals: [30],
  muteWhenInLesson: false,
  callNotificationsEnabled: true,
};
const disabledReminders = { ...activeReminders, enabled: false, intervals: [] };

const renderWithProviders = (ui: React.ReactElement, scope: ReturnType<typeof fork>) =>
  render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>{ui}</ThemeProvider>
    </EffectorProvider>
  );

describe("ReminderSettings", () => {
  it("should render title", () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, disabledReminders],
        [notificationsModel.$pushPermission, "default"],
        [notificationsModel.$isPushSubscribed, false],
        [notificationsModel.$vapidKey, null],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.getByText("Напоминания об уроках")).toBeInTheDocument();
  });

  it.each([false, true])(
    "should hide reminder settings without the push subscription APIs (reminders enabled: %s)",
    (enabled) => {
      const scope = fork({
        values: [
          [notificationsModel.$hasPushSubscriptionApis, false],
          [notificationsModel.$isPushSupported, false],
          [notificationsModel.$reminderSettings, { ...activeReminders, enabled }],
        ],
      });

      renderWithProviders(<ReminderSettings />, scope);

      expect(screen.getByText("Ваш браузер не поддерживает push-уведомления")).toBeInTheDocument();
      expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
      expect(screen.queryByText("Напомнить за")).not.toBeInTheDocument();
    }
  );

  it("should let tutors manage active reminders in a tab that exposes the APIs but cannot subscribe", async () => {
    const user = userEvent.setup();
    const settings = { ...activeReminders, callNotificationsEnabled: false };
    const updateSettings = vi.fn(async (): Promise<ReminderSettingsResponse> => ({
      ...settings,
      enabled: false,
    }));
    const unsubscribe = vi.fn();
    const scope = fork({
      values: [
        [notificationsModel.$hasPushSubscriptionApis, true],
        [notificationsModel.$isPushSupported, false],
        [notificationsModel.$serviceWorkerRegistration, {} as ServiceWorkerRegistration],
        [notificationsModel.$reminderSettings, settings],
      ],
      handlers: [
        [notificationsModel.updateSettingsFx, updateSettings],
        [notificationsModel.unsubscribePushFx, unsubscribe],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.getByText("Напомнить за")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Не беспокоить во время урока" })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Включить напоминания", checked: true }));

    expect(updateSettings).toHaveBeenCalledWith({ enabled: false });
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("should render toggle switch", () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, disabledReminders],
        [notificationsModel.$pushPermission, "default"],
        [notificationsModel.$isPushSubscribed, false],
        [notificationsModel.$vapidKey, null],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.getByText("Включить напоминания")).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });

  it("should show interval chips when enabled", () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, { ...activeReminders, intervals: [5, 30] }],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.getByText("Напомнить за")).toBeInTheDocument();
    expect(screen.getByText("5 мин")).toBeInTheDocument();
    expect(screen.getByText("10 мин")).toBeInTheDocument();
    expect(screen.getByText("15 мин")).toBeInTheDocument();
    expect(screen.getByText("30 мин")).toBeInTheDocument();
    expect(screen.getByText("1 час")).toBeInTheDocument();
  });

  it("should show mute toggle when enabled", () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, activeReminders],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.getByText("Не беспокоить во время урока")).toBeInTheDocument();
  });

  it("should not show interval chips when disabled", () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, disabledReminders],
        [notificationsModel.$pushPermission, "default"],
        [notificationsModel.$isPushSubscribed, false],
        [notificationsModel.$vapidKey, null],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.queryByText("Напомнить за")).not.toBeInTheDocument();
    expect(screen.queryByText("5 мин")).not.toBeInTheDocument();
  });

  it("should leave the denied notifications help to the calls card (regression)", () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, disabledReminders],
        [notificationsModel.$pushPermission, "denied"],
        [notificationsModel.$isPushSubscribed, false],
        [notificationsModel.$vapidKey, null],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    expect(screen.queryByText(/Уведомления заблокированы/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Уведомления запрещены/)).not.toBeInTheDocument();
  });

  it("should call unsubscribePushFx when disabling reminders while subscribed", async () => {
    const user = userEvent.setup();
    const mockSwRegistration = {} as ServiceWorkerRegistration;
    const unsubscribeMock = vi.fn();
    const settings = { ...activeReminders, callNotificationsEnabled: false };
    const updateSettings = vi.fn(async (): Promise<ReminderSettingsResponse> => ({
      ...settings,
      enabled: false,
    }));

    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, settings],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, mockSwRegistration],
      ],
      handlers: [
        [notificationsModel.unsubscribePushFx, unsubscribeMock],
        [notificationsModel.updateSettingsFx, updateSettings],
      ],
    });

    renderWithProviders(<ReminderSettings />, scope);

    await user.click(screen.getByRole("checkbox", { name: "Включить напоминания", checked: true }));

    expect(unsubscribeMock).toHaveBeenCalledWith(mockSwRegistration);
    expect(updateSettings).toHaveBeenCalledWith({
      enabled: false,
      callNotificationsEnabled: false,
    });
    expect(screen.getByRole("checkbox", { name: "Включить напоминания" })).not.toBeChecked();
  });

  it("should handle interval chip click", async () => {
    const user = userEvent.setup();
    const updatedSettings = { ...activeReminders, intervals: [30, 5] };
    const updateSettings = vi.fn(async (): Promise<ReminderSettingsResponse> => updatedSettings);
    const scope = fork({
      values: [
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$reminderSettings, activeReminders],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, null],
      ],
      handlers: [[notificationsModel.updateSettingsFx, updateSettings]],
    });

    renderWithProviders(<ReminderSettings />, scope);

    await user.click(screen.getByRole("button", { name: "5 мин" }));

    expect(updateSettings).toHaveBeenCalledWith({ intervals: [30, 5] });
    expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(updatedSettings);
  });
});
