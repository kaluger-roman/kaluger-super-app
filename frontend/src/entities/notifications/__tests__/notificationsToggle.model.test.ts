import { allSettled, fork } from "effector";
import { describe, expect, it, vi } from "vitest";

import { userModel } from "@entities/user";
import { notificationsApi } from "@shared";
import type { User } from "@shared";

import { DEFAULT_REMINDER_SETTINGS } from "../notifications.constants";
import * as notificationsModel from "../notifications.model";
import type { PushPermissionState, ReminderSettings } from "../notifications.types";
import { $autoSubscribeAttempted, autoSubscribePushFx } from "../notificationsSubscription.model";
import "../index";

const REGISTRATION = {} as ServiceWorkerRegistration;
const TUTOR = { id: "tutor-1", name: "Анна", email: "anna@example.com" } as User;

type Device = {
  settings: Pick<ReminderSettings, "enabled" | "callNotificationsEnabled"> & {
    newsNotificationsEnabled?: boolean;
  };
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
      expect(sync).toHaveBeenCalledWith({
        registration: REGISTRATION,
        vapidKey: "vapid-key",
        controller: expect.any(AbortController),
      });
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

const toggles = {
  lessons: notificationsModel.remindersToggled,
  calls: notificationsModel.callNotificationsToggled,
  news: notificationsModel.newsNotificationsToggled,
};
const fields = {
  lessons: "enabled",
  calls: "callNotificationsEnabled",
  news: "newsNotificationsEnabled",
} as const;
const onlyNews = {
  ...DEFAULT_REMINDER_SETTINGS,
  callNotificationsEnabled: false,
  newsNotificationsEnabled: true,
};

describe("one subscription for three categories", () => {
  it.each([
    ["news", "lessons", "calls"],
    ["news", "calls", "lessons"],
    ["lessons", "news", "calls"],
    ["lessons", "calls", "news"],
    ["calls", "lessons", "news"],
    ["calls", "news", "lessons"],
  ] as const)(
    "switches %s, %s and %s off and back on without touching the other categories",
    async (...order) => {
      let settings = {
        ...DEFAULT_REMINDER_SETTINGS,
        enabled: true,
        newsNotificationsEnabled: true,
        intervals: [15],
      };
      const update = vi.fn((patch: Partial<ReminderSettings>) => {
        settings = { ...settings, ...patch };
        return settings;
      });
      const unsubscribe = vi.fn();
      const subscribe = vi.fn();
      const scope = fork({
        values: [
          [notificationsModel.$reminderSettings, settings],
          [notificationsModel.$isPushSubscribed, true],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$vapidKey, "key"],
          [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
          [notificationsModel.$pushPermission, "granted"],
        ],
        handlers: [
          [notificationsModel.updateSettingsFx, update],
          [notificationsModel.unsubscribePushFx, unsubscribe],
          [notificationsModel.subscribePushFx, subscribe],
        ],
      });
      for (const enabled of [false, true]) {
        for (const key of order) {
          await allSettled(toggles[key], { scope });
          expect(update).toHaveBeenLastCalledWith({ [fields[key]]: enabled });
          expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(settings);
          expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(
            enabled || key !== order[2]
          );
        }
      }
      expect(unsubscribe).toHaveBeenCalledExactlyOnceWith(REGISTRATION);
      expect(subscribe).toHaveBeenCalledOnce();
      expect(update).toHaveBeenCalledTimes(6);
    }
  );

  it("waits for confirmation of an existing device for this tutor before marking it connected", async () => {
    let finish!: (value: boolean) => void;
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const sync = vi.fn(() => pending);
    const lookup = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$vapidKey, "key"],
      ],
      handlers: [
        [notificationsModel.loadSettingsFx, () => onlyNews],
        [notificationsModel.checkPushSubscriptionFx, () => true],
        [notificationsModel.syncSubscriptionFx, sync],
      ],
    });
    await allSettled(notificationsModel.serviceWorkerRegistered, {
      scope: lookup,
      params: REGISTRATION,
    });
    expect(lookup.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    const loading = allSettled(notificationsModel.loadSettings, { scope: lookup });
    await vi.waitFor(() => expect(sync).toHaveBeenCalledOnce());
    expect(lookup.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    const logout = allSettled(userModel.tutorSessionCleared, { scope: lookup });
    finish(true);
    await Promise.all([loading, logout]);
    expect(lookup.getState(notificationsModel.$isPushSubscribed)).toBe(false);
  });

  it("rebinds the newly activated worker while an older synchronization is still pending", async () => {
    const { scope, sync } = tutorDevice({
      settings: { enabled: false, callNotificationsEnabled: true, newsNotificationsEnabled: true },
      subscribed: true,
    });
    let finish!: (value: boolean) => void;
    sync.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      })
    );
    const first = allSettled(notificationsModel.loadSettings, { scope });
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    const activated = allSettled(notificationsModel.serviceWorkerActivated, { scope });
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(2));
    expect(sync.mock.calls[0][0].controller.signal.aborted).toBe(true);
    finish(false);
    await Promise.all([first, activated]);
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
  });

  it("starts a current tutor binding even if the previous tutor's request has not settled", async () => {
    const { scope, sync } = tutorDevice({
      settings: { enabled: false, callNotificationsEnabled: true },
      subscribed: true,
    });
    let finish!: (value: boolean) => void;
    sync.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      })
    );
    const first = allSettled(notificationsModel.loadSettings, { scope });
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    const logout = allSettled(userModel.tutorSessionCleared, { scope });
    const login = allSettled(userModel.$user, { scope, params: { ...TUTOR, id: "new-tutor" } });
    const lookup = allSettled(notificationsModel.checkPushSubscriptionFx, {
      scope,
      params: REGISTRATION,
    });
    const current = allSettled(notificationsModel.loadSettings, { scope });
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(2));
    finish(false);
    await Promise.all([first, logout, login, lookup, current]);
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
  });

  it("restores a cached subscription after the preceding tab already removed it", async () => {
    const settings = { ...onlyNews, enabled: false, newsNotificationsEnabled: false };
    const subscribe = vi.fn().mockResolvedValue(undefined);
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$areSettingsLoaded, true],
        [notificationsModel.$reminderSettings, settings],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
        [$autoSubscribeAttempted, true],
      ],
      handlers: [
        [notificationsModel.updateSettingsFx, () => ({ ...settings, enabled: true })],
        [notificationsModel.checkPushSubscriptionFx, () => false],
        [autoSubscribePushFx, subscribe],
      ],
    });
    await allSettled(notificationsModel.remindersToggled, { scope });
    expect(subscribe).toHaveBeenCalledOnce();
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
    expect(scope.getState(notificationsModel.$reminderSettings).enabled).toBe(true);
  });

  it("reloads the account and restores a subscription if another tab enables a category during removal", async () => {
    let settings = { ...onlyNews };
    let finish!: () => void;
    const removal = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const subscribe = vi.fn().mockResolvedValue(undefined);
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$areSettingsLoaded, true],
        [notificationsModel.$reminderSettings, settings],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [
          notificationsModel.updateSettingsFx,
          (patch: Partial<ReminderSettings>) => (settings = { ...settings, ...patch }),
        ],
        [notificationsModel.loadSettingsFx, () => settings],
        [notificationsModel.unsubscribePushFx, removal],
        [autoSubscribePushFx, subscribe],
      ],
    });
    const disabled = allSettled(notificationsModel.newsNotificationsToggled, { scope });
    await vi.waitFor(() => expect(removal).toHaveBeenCalledOnce());
    settings = { ...settings, callNotificationsEnabled: true };
    finish();
    await disabled;
    expect(subscribe).toHaveBeenCalledOnce();
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
    expect(scope.getState(notificationsModel.$reminderSettings).callNotificationsEnabled).toBe(
      true
    );
  });

  it("ignores an old tutor's settings after signing in again", async () => {
    let finish!: (value: ReminderSettings) => void;
    const pending = new Promise<ReminderSettings>((resolve) => {
      finish = resolve;
    });
    const scope = fork({
      values: [[userModel.$user, TUTOR]],
      handlers: [
        [
          notificationsModel.loadSettingsFx,
          vi.fn().mockReturnValueOnce(pending).mockResolvedValue(DEFAULT_REMINDER_SETTINGS),
        ],
      ],
    });
    const load = allSettled(notificationsModel.loadSettings, { scope });
    const logout = allSettled(userModel.tutorSessionCleared, { scope });
    const login = allSettled(userModel.$user, { scope, params: { ...TUTOR, id: "new-tutor" } });
    const current = allSettled(notificationsModel.loadSettings, { scope });
    finish(onlyNews);
    await Promise.all([load, logout, login, current]);
    expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(DEFAULT_REMINDER_SETTINGS);
  });

  it("does not write to the new account when a manual subscription resolves after logout", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const update = vi.fn();
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.subscribePushFx, () => pending],
        [notificationsModel.updateSettingsFx, update],
      ],
    });
    const enabling = allSettled(notificationsModel.remindersToggled, { scope });
    const logout = allSettled(userModel.tutorSessionCleared, { scope });
    finish();
    await Promise.all([enabling, logout]);
    expect(update).not.toHaveBeenCalled();
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
  });

  it("preserves the endpoint when another device has just enabled calls", async () => {
    const unsubscribe = vi.fn();
    const scope = fork({
      values: [
        [notificationsModel.$reminderSettings, onlyNews],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.updateSettingsFx, () => DEFAULT_REMINDER_SETTINGS],
        [notificationsModel.unsubscribePushFx, unsubscribe],
      ],
    });
    await allSettled(notificationsModel.newsNotificationsToggled, { scope });
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(DEFAULT_REMINDER_SETTINGS);
  });
});

describe("pending account changes", () => {
  it.each(["default", "denied"] as const)(
    "detaches a device after permission returns to %s, preserving the account choice",
    async (permission) => {
      const unsubscribe = vi.fn();
      const update = vi.fn();
      const scope = fork({
        values: [
          [notificationsModel.$areSettingsLoaded, true],
          [notificationsModel.$reminderSettings, onlyNews],
          [notificationsModel.$isPushSubscribed, true],
          [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
        ],
        handlers: [
          [notificationsModel.readPushPermissionFx, () => permission],
          [notificationsModel.unsubscribePushFx, unsubscribe],
          [notificationsModel.updateSettingsFx, update],
        ],
      });
      await allSettled(notificationsModel.readPushPermissionFx, { scope });
      expect(unsubscribe).toHaveBeenCalledExactlyOnceWith(REGISTRATION);
      expect(update).not.toHaveBeenCalled();
      expect(scope.getState(notificationsModel.$newsNotificationsEnabled)).toBe(true);
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    }
  );

  it("stops showing a confirmed subscription when the browser drops it", async () => {
    const scope = fork({
      values: [
        [notificationsModel.$areSettingsLoaded, true],
        [notificationsModel.$reminderSettings, onlyNews],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$isPushSupported, true],
      ],
      handlers: [[notificationsModel.checkPushSubscriptionFx, () => false]],
    });
    await allSettled(notificationsModel.serviceWorkerRegistered, { scope, params: REGISTRATION });
    expect(scope.getState(notificationsModel.$newsNotificationsEnabled)).toBe(true);
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
  });

  it("loads the next account while an old save is pending and ignores its result", async () => {
    let finish!: (settings: ReminderSettings) => void;
    const pending = new Promise<ReminderSettings>((resolve) => {
      finish = resolve;
    });
    const scope = fork({
      values: [[notificationsModel.$reminderSettings, onlyNews]],
      handlers: [
        [notificationsModel.updateSettingsFx, () => pending],
        [notificationsModel.loadSettingsFx, () => ({ ...onlyNews, intervals: [15] })],
      ],
    });
    const save = allSettled(notificationsModel.newsNotificationsToggled, { scope });
    const logout = allSettled(userModel.tutorSessionCleared, { scope });
    const login = allSettled(userModel.$user, { scope, params: { ...TUTOR, id: "second" } });
    const load = allSettled(notificationsModel.loadSettings, { scope });
    finish({ ...onlyNews, newsNotificationsEnabled: false });
    await Promise.all([save, logout, login, load]);
    expect(scope.getState(notificationsModel.$reminderSettings)).toEqual({
      ...onlyNews,
      intervals: [15],
    });
  });

  it("rechecks the account before retrying cleanup after a different device enabled news", async () => {
    const unsubscribe = vi.fn();
    const scope = fork({
      values: [
        [notificationsModel.$reminderSettings, { ...onlyNews, newsNotificationsEnabled: false }],
        [notificationsModel.$unsubscribeFailed, true],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.loadSettingsFx, () => onlyNews],
        [notificationsModel.unsubscribePushFx, unsubscribe],
      ],
    });
    await allSettled(notificationsModel.retryUnsubscribe, { scope });
    expect(scope.getState(notificationsModel.$newsNotificationsEnabled)).toBe(true);
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("cleans a known local endpoint after permission returns to default even without binding confirmation", async () => {
    const unsubscribe = vi.fn();
    const scope = fork({
      values: [
        [notificationsModel.$areSettingsLoaded, true],
        [notificationsModel.$reminderSettings, onlyNews],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$isPushSubscribed, false],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.readPushPermissionFx, () => "default"],
        [notificationsModel.unsubscribePushFx, unsubscribe],
      ],
    });
    await allSettled(notificationsModel.readPushPermissionFx, { scope });
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(scope.getState(notificationsModel.$hasLocalSubscription)).toBe(false);
  });

  it("can restore a device in the same session when another device enables a category after cleanup", async () => {
    const unsubscribe = vi.fn();
    const restore = vi.fn();
    const load = vi
      .fn()
      .mockResolvedValueOnce({ ...onlyNews, newsNotificationsEnabled: false })
      .mockResolvedValueOnce({ ...onlyNews, newsNotificationsEnabled: false })
      .mockResolvedValueOnce(onlyNews);
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$hasLocalSubscription, true],
        [$autoSubscribeAttempted, true],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.loadSettingsFx, load],
        [notificationsModel.unsubscribePushFx, unsubscribe],
        [autoSubscribePushFx, restore],
      ],
    });
    await allSettled(notificationsModel.loadSettings, { scope });
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    await allSettled(notificationsModel.loadSettings, { scope });
    expect(restore).toHaveBeenCalledOnce();
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
  });

  it("keeps the local device and reloads settings when the server refuses stale cleanup", async () => {
    const scope = fork({
      values: [
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.unsubscribePushFx, () => false],
        [notificationsModel.loadSettingsFx, () => onlyNews],
        [notificationsModel.readPushPermissionFx, () => "granted"],
      ],
    });
    await allSettled(notificationsModel.unsubscribePushFx, { scope, params: REGISTRATION });
    expect(scope.getState(notificationsModel.$newsNotificationsEnabled)).toBe(true);
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
    expect(scope.getState(notificationsModel.$hasLocalSubscription)).toBe(true);
    expect(scope.getState(notificationsModel.$unsubscribeFailed)).toBe(false);
  });

  it("retries a failed server rebind when settings are refreshed in the same session", async () => {
    const sync = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(true);
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.loadSettingsFx, () => onlyNews],
        [notificationsModel.syncSubscriptionFx, sync],
      ],
    });
    await allSettled(notificationsModel.loadSettings, { scope });
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    await allSettled(notificationsModel.loadSettings, { scope });
    expect(sync).toHaveBeenCalledTimes(2);
    expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
  });

  it("does not repeat cleanup when permission was granted again before the server kept the device", async () => {
    const unsubscribe = vi.fn().mockResolvedValue(false);
    const read = vi.fn().mockResolvedValueOnce("default").mockResolvedValueOnce("granted");
    const scope = fork({
      values: [
        [notificationsModel.$areSettingsLoaded, true],
        [notificationsModel.$reminderSettings, onlyNews],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$isPushSubscribed, true],
        [notificationsModel.$serviceWorkerRegistration, REGISTRATION],
      ],
      handlers: [
        [notificationsModel.readPushPermissionFx, read],
        [notificationsModel.unsubscribePushFx, unsubscribe],
        [notificationsModel.loadSettingsFx, () => onlyNews],
      ],
    });
    await allSettled(notificationsModel.readPushPermissionFx, { scope });
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(scope.getState(notificationsModel.$pushPermission)).toBe("granted");
    expect(scope.getState(notificationsModel.$hasLocalSubscription)).toBe(true);
  });

  it("removes a late-created subscription from key rotation in a cancelled sync", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    let settings = { ...onlyNews };
    let local: PushSubscription | null;
    const old = {
      endpoint: "https://push.example/old",
      options: { applicationServerKey: Uint8Array.of(4, 42).buffer },
      unsubscribe: vi.fn(async () => {
        local = null;
        return true;
      }),
    } as unknown as PushSubscription;
    const newSubscription = {
      endpoint: "https://push.example/new",
      toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }),
      unsubscribe: vi.fn(async () => {
        local = null;
        return true;
      }),
    } as unknown as PushSubscription;
    local = old;
    let finish!: () => void;
    const native = vi.fn(
      () =>
        new Promise<PushSubscription>((resolve) => {
          finish = () => {
            local = newSubscription;
            resolve(newSubscription);
          };
        })
    );
    const registration = {
      pushManager: { getSubscription: vi.fn(async () => local), subscribe: native },
    } as unknown as ServiceWorkerRegistration;
    const server = vi.spyOn(notificationsApi, "unsubscribe").mockResolvedValue(undefined);
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$hasLocalSubscription, true],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$serviceWorkerRegistration, registration],
      ],
      handlers: [
        [notificationsModel.loadSettingsFx, () => settings],
        [
          notificationsModel.updateSettingsFx,
          (patch: Partial<ReminderSettings>) => (settings = { ...settings, ...patch }),
        ],
      ],
    });
    try {
      const loading = allSettled(notificationsModel.loadSettings, { scope });
      await vi.waitFor(() => expect(native).toHaveBeenCalledOnce());
      const disabling = allSettled(notificationsModel.newsNotificationsToggled, { scope });
      await vi.waitFor(() =>
        expect(scope.getState(notificationsModel.$newsNotificationsEnabled)).toBe(false)
      );
      finish();
      await Promise.all([loading, disabling]);
      expect(server).toHaveBeenCalledWith("https://push.example/new", "inactive", {
        p256dh: "p",
        auth: "a",
      });
      expect(newSubscription.unsubscribe).toHaveBeenCalledOnce();
      expect(local).toBeNull();
    } finally {
      server.mockRestore();
    }
  });

  it("removes a native subscription created after the last category was disabled during restoration", async () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    let settings = { ...onlyNews };
    let local: PushSubscription | null = null;
    const browserUnsubscribe = vi.fn(async () => {
      local = null;
      return true;
    });
    const subscription = {
      endpoint: "https://push.example/late",
      toJSON: () => ({ keys: { p256dh: "p", auth: "a" } }),
      unsubscribe: browserUnsubscribe,
    } as unknown as PushSubscription;
    let finish!: () => void;
    const createNative = vi.fn(
      () =>
        new Promise<PushSubscription>((resolve) => {
          finish = () => {
            local = subscription;
            resolve(subscription);
          };
        })
    );
    const registration = {
      pushManager: { getSubscription: vi.fn(async () => local), subscribe: createNative },
    } as unknown as ServiceWorkerRegistration;
    const unsubscribe = vi.spyOn(notificationsApi, "unsubscribe").mockResolvedValue(undefined);
    const scope = fork({
      values: [
        [userModel.$user, TUTOR],
        [notificationsModel.$vapidKey, "key"],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$serviceWorkerRegistration, registration],
      ],
      handlers: [
        [notificationsModel.loadSettingsFx, () => settings],
        [
          notificationsModel.updateSettingsFx,
          (patch: Partial<ReminderSettings>) => (settings = { ...settings, ...patch }),
        ],
      ],
    });
    try {
      const loading = allSettled(notificationsModel.loadSettings, { scope });
      await vi.waitFor(() => expect(createNative).toHaveBeenCalledOnce());
      const disable = allSettled(notificationsModel.newsNotificationsToggled, { scope });
      await vi.waitFor(() =>
        expect(scope.getState(notificationsModel.$newsNotificationsEnabled)).toBe(false)
      );
      finish();
      await Promise.all([loading, disable]);
      expect(unsubscribe).toHaveBeenCalledWith(subscription.endpoint, "inactive", {
        p256dh: "p",
        auth: "a",
      });
      expect(browserUnsubscribe).toHaveBeenCalledOnce();
      expect(local).toBeNull();
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    } finally {
      unsubscribe.mockRestore();
    }
  });

  it("ignores a late failure of the previous account's unsubscribe", async () => {
    let reject!: (error: Error) => void;
    const pending = new Promise<void>((_, fail) => {
      reject = fail;
    });
    const scope = fork({
      handlers: [[notificationsModel.unsubscribePushFx, () => pending]],
    });
    const cleanup = allSettled(notificationsModel.unsubscribePushFx, {
      scope,
      params: REGISTRATION,
    });
    const logout = allSettled(userModel.tutorSessionCleared, { scope });
    reject(new Error("timeout"));
    await Promise.all([cleanup, logout]);
    expect(scope.getState(notificationsModel.$unsubscribeFailed)).toBe(false);
  });
});
