import { ThemeProvider } from "@mui/material";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fork } from "effector";
import { Provider } from "effector-react";
import { describe, expect, it, vi } from "vitest";

import { newsDeviceModel, notificationsModel } from "@entities";
import type { ReminderSettings, PushPermissionState } from "@entities";
import { theme } from "@shared";

import { NewsNotificationSettings } from "../NewsNotificationSettings";

const renderSettings = ({
  permission = "default",
  supported = true,
  enabled = false,
  subscribed = false,
  compatible = true,
  loadFailed = false,
}: {
  permission?: PushPermissionState;
  supported?: boolean;
  enabled?: boolean;
  subscribed?: boolean;
  compatible?: boolean;
  loadFailed?: boolean;
} = {}) => {
  let settings: ReminderSettings = {
    enabled: false,
    callNotificationsEnabled: false,
    muteWhenInLesson: false,
    intervals: [],
    newsNotificationsEnabled: enabled,
  };
  const update = vi.fn((patch: Partial<ReminderSettings>) => {
    settings = { ...settings, ...patch };
    return settings;
  });
  const subscribe = vi.fn();
  const unsubscribe = vi.fn();
  const scope = fork({
    values: [
      [notificationsModel.$reminderSettings, settings],
      [notificationsModel.$areSettingsLoaded, !loadFailed],
      [notificationsModel.$settingsLoadFailed, loadFailed],
      [notificationsModel.$pushPermission, permission],
      [notificationsModel.$isPushSupported, supported],
      [notificationsModel.$isPushSubscribed, subscribed],
      [newsDeviceModel.$hasCompatibleNewsWorker, compatible],
      [newsDeviceModel.$isNewsDeviceReady, subscribed && compatible],
      [notificationsModel.$vapidKey, "key"],
      [
        notificationsModel.$serviceWorkerRegistration,
        {
          active: {
            scriptURL: compatible
              ? "https://app.example/push-sw.js?news=1"
              : "https://app.example/push-sw.js",
          },
        } as unknown as ServiceWorkerRegistration,
      ],
    ],
    handlers: [
      [notificationsModel.updateSettingsFx, update],
      [notificationsModel.loadSettingsFx, () => settings],
      [notificationsModel.subscribePushFx, subscribe],
      [newsDeviceModel.checkNewsDeviceFx, () => ({ ready: compatible, bound: true })],
      [notificationsModel.unsubscribePushFx, unsubscribe],
    ],
  });
  render(
    <Provider value={scope}>
      <ThemeProvider theme={theme}>
        <NewsNotificationSettings />
      </ThemeProvider>
    </Provider>
  );
  return {
    toggle: screen.getByRole("checkbox", { name: "Уведомления о новостях" }),
    update,
    subscribe,
    unsubscribe,
  };
};

describe("NewsNotificationSettings", () => {
  it("clears the failed settings message after an explicit successful reload", async () => {
    const { toggle } = renderSettings({ enabled: true, loadFailed: true });
    expect(screen.getByText("Не удалось загрузить настройки уведомлений.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Повторить загрузку" }));
    expect(await screen.findByRole("button", { name: "Подключить это устройство" })).toBeVisible();
    expect(toggle).not.toBeDisabled();
    expect(
      screen.queryByText("Не удалось загрузить настройки уведомлений.")
    ).not.toBeInTheDocument();
  });

  it("shows that an already subscribed older worker still needs updating for news", () => {
    renderSettings({ enabled: true, subscribed: true, permission: "granted", compatible: false });
    expect(screen.getByText(/Обновите приложение, чтобы получать новости/)).toBeInTheDocument();
    expect(screen.queryByText("Уведомления на этом устройстве включены")).not.toBeInTheDocument();
  });

  it.each([{ permission: "denied" as const }, { supported: false }])(
    "still manages the account if the current browser is unavailable (%j)",
    async (options) => {
      const { toggle, update, subscribe } = renderSettings(options);
      expect(toggle).not.toBeChecked();
      expect(
        screen.getByText(/Настройка действует для других ваших устройств/)
      ).toBeInTheDocument();
      await userEvent.click(toggle);
      expect(update).toHaveBeenCalledExactlyOnceWith({ newsNotificationsEnabled: true });
      expect(toggle).toBeChecked();
      expect(subscribe).not.toHaveBeenCalled();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    }
  );

  it("requests browser permission only when explicitly connecting, including after a failure", async () => {
    const { toggle, subscribe, update } = renderSettings();
    await userEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(subscribe).not.toHaveBeenCalled();
    subscribe.mockRejectedValueOnce(new Error("unavailable"));
    await userEvent.click(screen.getByRole("button", { name: "Подключить это устройство" }));
    expect(toggle).toBeChecked();
    await userEvent.click(await screen.findByRole("button", { name: "Подключить это устройство" }));
    expect(subscribe).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Уведомления на этом устройстве включены")).toBeInTheDocument();
  });

  it("keeps the account choice off and retries only device cleanup", async () => {
    const { toggle, unsubscribe, update } = renderSettings({
      enabled: true,
      subscribed: true,
      permission: "granted",
    });
    unsubscribe.mockRejectedValueOnce(new Error("offline"));
    await userEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    const retry = await screen.findByRole("button", { name: "Повторить отключение" });
    await userEvent.click(retry);
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(unsubscribe).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledExactlyOnceWith({ newsNotificationsEnabled: false });
  });

  it("keeps the subscription on when saving fails", async () => {
    const { toggle, unsubscribe, update } = renderSettings({
      enabled: true,
      subscribed: true,
      permission: "granted",
    });
    update.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    await userEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(screen.getByText("Уведомления на этом устройстве включены")).toBeInTheDocument();
  });
});
