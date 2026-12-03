import { allSettled, fork } from "effector";
import { describe, expect, it, vi } from "vitest";

import { userModel } from "@entities/user";
import type { User } from "@shared";

import { DEFAULT_REMINDER_SETTINGS } from "../notifications.constants";
import * as notificationsModel from "../notifications.model";
import type { PushPermissionState, ReminderSettings } from "../notifications.types";
import { autoSubscribePushFx } from "../notificationsSubscription.model";
import "../index";

const REGISTRATION = {} as ServiceWorkerRegistration;
const TUTOR = { id: "tutor-1", name: "Анна", email: "anna@example.com" } as User;

type Device = {
  settings: Pick<ReminderSettings, "enabled" | "callNotificationsEnabled">;
  permission?: PushPermissionState;
  subscribed?: boolean;
  supported?: boolean;
};

const tutorDevice = ({
  settings,
  permission = "granted",
  subscribed = false,
  supported = true,
}: Device) => {
  const subscribe = vi.fn();
  const sync = vi.fn().mockResolvedValue(true);
  const scope = fork({
    values: [
      [userModel.$user, TUTOR],
      [notificationsModel.$pushPermission, permission],
      [notificationsModel.$isPushSupported, supported],
      [notificationsModel.$isPushSubscribed, subscribed],
      [notificationsModel.$vapidKey, "vapid-key"],
      [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
    ],
    handlers: [
      [notificationsModel.loadSettingsFx, () => ({ ...DEFAULT_REMINDER_SETTINGS, ...settings })],
      [autoSubscribePushFx, subscribe],
      [notificationsModel.checkPushSubscriptionFx, () => subscribed],
      [notificationsModel.syncSubscriptionFx, sync],
    ],
  });
  return { scope, subscribe, sync };
};

describe("entities/notifications/notificationsToggle.model", () => {
  describe("subscribing the device on start", () => {
    it("should bring back the subscription for calls when reminders are off", async () => {
      const { scope, subscribe } = tutorDevice({
        settings: { enabled: false, callNotificationsEnabled: true },
      });

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ vapidKey: "vapid-key", registration: REGISTRATION })
      );
    });

    it("should not ask for permission on start for calls alone", async () => {
      const { scope, subscribe } = tutorDevice({
        settings: { enabled: false, callNotificationsEnabled: true },
        permission: "default",
      });

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(subscribe).not.toHaveBeenCalled();
    });

    it("should leave the device alone when reminders and calls are both off", async () => {
      const { scope, subscribe } = tutorDevice({
        settings: { enabled: false, callNotificationsEnabled: false },
      });

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(subscribe).not.toHaveBeenCalled();
    });

    it("should wait for the tutor's settings instead of acting on the defaults", async () => {
      const { scope, subscribe } = tutorDevice({
        settings: { enabled: false, callNotificationsEnabled: false },
      });

      await allSettled(notificationsModel.checkPushSubscriptionFx, { scope, params: REGISTRATION });

      expect(subscribe).not.toHaveBeenCalled();
    });
  });

  describe("binding a subscription the browser already holds to this tutor", () => {
    it("should not send a previous subscription when Web Push is unavailable", async () => {
      const { scope, sync } = tutorDevice({
        settings: { enabled: true, callNotificationsEnabled: true },
        subscribed: true,
        supported: false,
      });

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(sync).not.toHaveBeenCalled();
    });

    it("should send it again once the tutor's settings are known (regression: another account's subscription)", async () => {
      const { scope, subscribe, sync } = tutorDevice({
        settings: { enabled: false, callNotificationsEnabled: true },
        subscribed: true,
      });

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(sync).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledWith({ registration: REGISTRATION, vapidKey: "vapid-key" });
      expect(subscribe).not.toHaveBeenCalled();
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
    });

    it("should send it once per tutor session", async () => {
      const { scope, sync } = tutorDevice({
        settings: { enabled: true, callNotificationsEnabled: false },
        subscribed: true,
      });

      await allSettled(notificationsModel.loadSettings, { scope });
      await allSettled(notificationsModel.loadSettings, { scope });
      await allSettled(notificationsModel.checkPushSubscriptionFx, { scope, params: REGISTRATION });

      expect(sync).toHaveBeenCalledTimes(1);
    });

    it.each<[string, Device]>([
      [
        "reminders and calls are both off",
        { settings: { enabled: false, callNotificationsEnabled: false }, subscribed: true },
      ],
      [
        "the permission is not granted",
        {
          settings: { enabled: true, callNotificationsEnabled: true },
          subscribed: true,
          permission: "default",
        },
      ],
      [
        "the browser holds no subscription",
        { settings: { enabled: false, callNotificationsEnabled: true } },
      ],
    ])("should leave it alone when %s", async (_case, device) => {
      const { scope, sync } = tutorDevice(device);

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(sync).not.toHaveBeenCalled();
    });

    it("should wait for the tutor's settings instead of acting on the defaults", async () => {
      const { scope, sync } = tutorDevice({
        settings: { enabled: true, callNotificationsEnabled: true },
      });

      await allSettled(notificationsModel.checkPushSubscriptionFx, { scope, params: REGISTRATION });

      expect(sync).not.toHaveBeenCalled();
    });

    it("should show the device as not subscribed when the server refused it", async () => {
      const { scope, sync } = tutorDevice({
        settings: { enabled: false, callNotificationsEnabled: true },
        subscribed: true,
      });
      sync.mockRejectedValue(new Error("403"));

      await allSettled(notificationsModel.loadSettings, { scope });

      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    });

    it("should send it again for the next tutor signed in on the tab", async () => {
      const { scope, sync } = tutorDevice({
        settings: { enabled: true, callNotificationsEnabled: true },
        subscribed: true,
      });
      await allSettled(notificationsModel.loadSettings, { scope });

      await allSettled(userModel.tutorSessionCleared, { scope });
      await allSettled(userModel.$user, { scope, params: TUTOR });
      await allSettled(notificationsModel.checkPushSubscriptionFx, { scope, params: REGISTRATION });
      await allSettled(notificationsModel.loadSettings, { scope });

      expect(sync).toHaveBeenCalledTimes(2);
    });

    it("syncs an existing subscription even if automatic registration has already started", async () => {
      let foundSubscription: (subscribed: boolean) => void = () => undefined;
      const lookup = new Promise<boolean>((resolve) => {
        foundSubscription = resolve;
      });
      let finishAutomatic: () => void = () => undefined;
      const automatic = new Promise<void>((resolve) => {
        finishAutomatic = resolve;
      });
      const subscribe = vi.fn(() => automatic);
      const sync = vi.fn().mockResolvedValue(true);
      const scope = fork({
        values: [
          [userModel.$user, TUTOR],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$pushPermission, "granted"],
          [notificationsModel.$vapidKey, "vapid-key"],
        ],
        handlers: [
          [notificationsModel.checkPushSubscriptionFx, () => lookup],
          [
            notificationsModel.loadSettingsFx,
            () => ({ ...DEFAULT_REMINDER_SETTINGS, enabled: true, intervals: [60] }),
          ],
          [autoSubscribePushFx, subscribe],
          [notificationsModel.syncSubscriptionFx, sync],
        ],
      });
      const registered = allSettled(notificationsModel.serviceWorkerRegistered, {
        scope,
        params: REGISTRATION,
      });
      const loaded = allSettled(notificationsModel.loadSettings, { scope });

      await vi.waitFor(() => {
        expect(scope.getState(notificationsModel.$reminderSettings).intervals).toEqual([60]);
        expect(subscribe).toHaveBeenCalledOnce();
      });
      expect(sync).not.toHaveBeenCalled();
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);

      foundSubscription(true);
      await vi.waitFor(() => expect(sync).toHaveBeenCalledOnce());
      finishAutomatic();
      await Promise.all([registered, loaded]);
      expect(sync).toHaveBeenCalledOnce();
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
    });
  });

  describe.each([
    ["logs out", userModel.logoutUser],
    ["is signed out by a student login", userModel.tutorSessionCleared],
  ] as const)("when the tutor %s", (_case, sessionEnded) => {
    it("should not subscribe the next session's device through the tutor API", async () => {
      const { scope, subscribe } = tutorDevice({
        settings: { enabled: true, callNotificationsEnabled: true },
        subscribed: true,
      });
      await allSettled(notificationsModel.loadSettings, { scope });

      await allSettled(sessionEnded, { scope });
      await allSettled(notificationsModel.checkPushSubscriptionFx, { scope, params: REGISTRATION });

      expect(subscribe).not.toHaveBeenCalled();
    });

    it("should forget the tutor's settings and subscription state", async () => {
      const { scope } = tutorDevice({
        settings: { enabled: true, callNotificationsEnabled: false },
        subscribed: true,
      });
      await allSettled(notificationsModel.loadSettings, { scope });

      await allSettled(sessionEnded, { scope });

      expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(
        DEFAULT_REMINDER_SETTINGS
      );
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    });
  });
});
