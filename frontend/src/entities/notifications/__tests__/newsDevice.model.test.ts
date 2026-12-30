import { allSettled, fork } from "effector";
import { describe, expect, it, vi } from "vitest";

import { userModel } from "@entities/user";
import type { User } from "@shared";

import * as newsDeviceModel from "../newsDevice.model";
import { DEFAULT_REMINDER_SETTINGS } from "../notifications.constants";
import * as notificationsModel from "../notifications.model";
import "../index";

const registration = {
  active: { scriptURL: "https://app.example/push-sw.js?news=1" },
} as unknown as ServiceWorkerRegistration;

describe("news device capability", () => {
  it("reports readiness only after the actual endpoint has been confirmed", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce({ ready: false, bound: true })
      .mockResolvedValueOnce({ ready: true, bound: true });
    const scope = fork({
      values: [[notificationsModel.$serviceWorkerRegistration, registration]],
      handlers: [[newsDeviceModel.checkNewsDeviceFx, check]],
    });
    await allSettled(newsDeviceModel.checkNewsDevice, { scope });
    expect(scope.getState(newsDeviceModel.$isNewsDeviceReady)).toBe(false);
    await allSettled(newsDeviceModel.checkNewsDevice, { scope });
    expect(scope.getState(newsDeviceModel.$isNewsDeviceReady)).toBe(true);
  });

  it("rebinds a compatible worker when the server still reports protocol zero", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce({ ready: false, bound: true })
      .mockResolvedValueOnce({ ready: false, bound: true })
      .mockResolvedValueOnce({ ready: false, bound: true })
      .mockResolvedValueOnce({ ready: true, bound: true });
    const sync = vi.fn().mockResolvedValue(true);
    const scope = fork({
      values: [
        [userModel.$user, { id: "tutor", name: "Анна", email: "anna@example.com" } as User],
        [notificationsModel.$serviceWorkerRegistration, registration],
        [notificationsModel.$areSettingsLoaded, true],
        [
          notificationsModel.$reminderSettings,
          { ...DEFAULT_REMINDER_SETTINGS, newsNotificationsEnabled: true },
        ],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$pushPermission, "granted"],
      ],
      handlers: [
        [newsDeviceModel.checkNewsDeviceFx, check],
        [notificationsModel.checkPushSubscriptionFx, () => true],
        [notificationsModel.syncSubscriptionFx, sync],
      ],
    });
    await allSettled(newsDeviceModel.checkNewsDevice, { scope });
    expect(sync).toHaveBeenCalledOnce();
    expect(check).toHaveBeenCalledTimes(2);
    expect(scope.getState(newsDeviceModel.$isNewsDeviceReady)).toBe(false);
    await allSettled(newsDeviceModel.checkNewsDevice, { scope });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenCalledTimes(4);
    expect(scope.getState(newsDeviceModel.$isNewsDeviceReady)).toBe(true);
  });

  it("ignores a late confirmation after the account ends", async () => {
    let finish!: (value: { ready: boolean; bound: boolean }) => void;
    const check = vi.fn(
      () =>
        new Promise<{ ready: boolean; bound: boolean }>((resolve) => {
          finish = resolve;
        })
    );
    const scope = fork({
      values: [[notificationsModel.$serviceWorkerRegistration, registration]],
      handlers: [[newsDeviceModel.checkNewsDeviceFx, check]],
    });
    const pending = allSettled(newsDeviceModel.checkNewsDevice, { scope });
    await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
    const ended = allSettled(notificationsModel.sessionEnded, { scope });
    finish({ ready: true, bound: true });
    await Promise.all([pending, ended]);
    expect(scope.getState(newsDeviceModel.$isNewsDeviceReady)).toBe(false);
    expect(scope.getState(newsDeviceModel.$isNewsDeviceChecking)).toBe(false);
  });

  it("invalidates a previously confirmed local connection when the server no longer has this endpoint", async () => {
    const scope = fork({
      values: [
        [notificationsModel.$serviceWorkerRegistration, registration],
        [notificationsModel.$isPushSubscribed, true],
        [newsDeviceModel.$isNewsDeviceReady, true],
      ],
      handlers: [[newsDeviceModel.checkNewsDeviceFx, () => ({ ready: false, bound: false })]],
    });
    await allSettled(newsDeviceModel.checkNewsDevice, { scope });
    expect(scope.getState(newsDeviceModel.$isNewsDeviceReady)).toBe(false);
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
  });
});
