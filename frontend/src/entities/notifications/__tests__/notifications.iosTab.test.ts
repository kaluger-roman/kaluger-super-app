// @vitest-isolate: initializes the notification model in an ordinary iOS browser tab.
import { allSettled, createWatch, fork } from "effector";
import { expect, it, vi } from "vitest";

import { userModel } from "@entities/user";
import { showNotification } from "@shared";
import type { User } from "@shared";

import { DEFAULT_REMINDER_SETTINGS } from "../notifications.constants";

const TUTOR: User = {
  id: "tutor-1",
  name: "Анна",
  email: "anna@example.com",
  createdAt: "2026-01-01T10:00:00.000Z",
  isEmailVerified: true,
  taxEnabled: false,
};

it("should start an iOS browser tab without a push prompt or error when reminders are enabled", async () => {
  const requestPermission = vi.fn().mockResolvedValue("denied");
  vi.stubGlobal("Notification", { permission: "default", requestPermission });
  vi.stubGlobal("PushManager", vi.fn());
  vi.stubGlobal("navigator", { userAgent: "iPhone", standalone: false, serviceWorker: {} });

  const { notificationsModel } = await import("../index");
  const getSubscription = vi.fn<PushManager["getSubscription"]>().mockResolvedValue(null);
  const pushManager: Pick<PushManager, "getSubscription"> = { getSubscription };
  const registration = { pushManager } as ServiceWorkerRegistration;
  const scope = fork({
    values: [[userModel.$user, TUTOR]],
    handlers: [
      [notificationsModel.loadVapidKeyFx, () => "vapid-key"],
      [notificationsModel.loadSettingsFx, () => ({ ...DEFAULT_REMINDER_SETTINGS, enabled: true })],
    ],
  });
  const toast = vi.fn();
  createWatch({ unit: showNotification, fn: toast, scope });

  await allSettled(notificationsModel.serviceWorkerRegistered, { scope, params: registration });
  await allSettled(notificationsModel.loadVapidKeyFx, { scope });
  await allSettled(notificationsModel.loadSettings, { scope });

  expect(requestPermission).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
  expect(getSubscription).not.toHaveBeenCalled();
  expect(scope.getState(notificationsModel.$serviceWorkerRegistration)).toBe(registration);
});
