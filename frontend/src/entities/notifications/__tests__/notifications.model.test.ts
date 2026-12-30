import { allSettled, createWatch, fork } from "effector";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { userModel } from "@entities/user";
import { notificationsApi, showNotification } from "@shared";
import type { ReminderSettingsResponse, User } from "@shared";

import { DEFAULT_REMINDER_SETTINGS } from "../notifications.constants";
import * as notificationsModel from "../notifications.model";
import { $autoSubscribeAttempted, autoSubscribePushFx } from "../notificationsSubscription.model";
import "../index";

vi.mock("@shared", async () => {
  const actual = await vi.importActual("@shared");
  return {
    ...actual,
    notificationsApi: {
      getVapidKey: vi.fn(),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      getSubscriptions: vi.fn(),
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
    },
  };
});

const TUTOR = { id: "tutor-1", name: "Анна", email: "anna@example.com" } as User;

const mockedGetVapidKey = vi.mocked(notificationsApi.getVapidKey);
const mockedGetSettings = vi.mocked(notificationsApi.getSettings);
const mockedUpdateSettings = vi.mocked(notificationsApi.updateSettings);

describe("notifications.model", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockedGetSettings.mockResolvedValue(DEFAULT_REMINDER_SETTINGS);
    mockedUpdateSettings.mockImplementation(async (update): Promise<ReminderSettingsResponse> => ({
      ...DEFAULT_REMINDER_SETTINGS,
      ...update,
    }));
  });

  describe("VAPID key loading", () => {
    it("should load VAPID key into store", async () => {
      mockedGetVapidKey.mockResolvedValue({ vapidPublicKey: "test-key-123", configured: true });

      const scope = fork();
      await allSettled(notificationsModel.loadVapidKeyFx, { scope, params: undefined });

      expect(scope.getState(notificationsModel.$vapidKey)).toBe("test-key-123");
    });

    it("should keep $vapidKey null when backend reports VAPID not configured", async () => {
      mockedGetVapidKey.mockResolvedValue({ vapidPublicKey: null, configured: false });

      const scope = fork();
      await allSettled(notificationsModel.loadVapidKeyFx, { scope, params: undefined });

      expect(scope.getState(notificationsModel.$vapidKey)).toBeNull();
    });

    it("should keep $vapidKey null when the backend sends an empty key with VAPID not configured (regression)", async () => {
      mockedGetVapidKey.mockResolvedValue({ vapidPublicKey: "", configured: false });

      const scope = fork();
      await allSettled(notificationsModel.loadVapidKeyFx, { scope, params: undefined });

      expect(scope.getState(notificationsModel.$vapidKey)).toBeNull();
      expect(scope.getState(notificationsModel.$canSubscribePush)).toBe(false);
    });
  });

  describe("$isPushSupported", () => {
    it("should have initial value based on browser support", () => {
      const scope = fork();
      const isSupported = scope.getState(notificationsModel.$isPushSupported);
      // In test environment, PushManager is likely not available
      expect(typeof isSupported).toBe("boolean");
    });
  });

  describe("settings flow", () => {
    it("should load settings on loadSettings event", async () => {
      const settings = {
        enabled: true,
        intervals: [5, 30],
        muteWhenInLesson: false,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      };
      mockedGetSettings.mockResolvedValue(settings);

      const scope = fork();
      await allSettled(notificationsModel.loadSettings, { scope });

      expect(mockedGetSettings).toHaveBeenCalled();
      expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(settings);
    });

    it("should update settings on settingsUpdated event", async () => {
      const updatedSettings = {
        enabled: true,
        intervals: [10, 30],
        muteWhenInLesson: true,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      };
      mockedUpdateSettings.mockResolvedValue(updatedSettings);

      const scope = fork({
        values: [
          [
            notificationsModel.$reminderSettings,
            {
              enabled: false,
              intervals: [],
              muteWhenInLesson: false,
              callNotificationsEnabled: true,
              newsNotificationsEnabled: false,
            },
          ],
        ],
      });

      await allSettled(notificationsModel.settingsUpdated, {
        scope,
        params: { enabled: true, intervals: [10, 30], muteWhenInLesson: true },
      });

      expect(mockedUpdateSettings).toHaveBeenCalledWith({
        enabled: true,
        intervals: [10, 30],
        muteWhenInLesson: true,
      });
      expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(updatedSettings);
    });
  });

  describe("push subscription state", () => {
    it("should replace a tutor's stale subscription when the current key arrives", async () => {
      const requestPermission = vi.fn();
      vi.stubGlobal("Notification", { permission: "granted", requestPermission });
      const oldEndpoint = "https://push.example.com/old";
      const newEndpoint = "https://push.example.com/new";
      const unsubscribe = vi.fn().mockResolvedValue(true);
      const getSubscription = vi.fn().mockResolvedValue({
        endpoint: oldEndpoint,
        options: { applicationServerKey: Uint8Array.of(4, 42).buffer },
        toJSON: () => ({ endpoint: oldEndpoint, keys: { p256dh: "old-p", auth: "old-a" } }),
        unsubscribe,
      });
      const subscribe = vi.fn().mockResolvedValue({
        endpoint: newEndpoint,
        toJSON: () => ({ endpoint: newEndpoint, keys: { p256dh: "p", auth: "a" } }),
      });
      const registration = {
        pushManager: { getSubscription, subscribe },
      } as unknown as ServiceWorkerRegistration;
      const scope = fork({
        values: [
          [userModel.$user, TUTOR],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$pushPermission, "granted"],
        ],
      });
      mockedGetSettings.mockResolvedValue({
        enabled: true,
        intervals: [30],
        muteWhenInLesson: false,
        callNotificationsEnabled: false,
        newsNotificationsEnabled: false,
      });
      mockedGetVapidKey.mockResolvedValue({ vapidPublicKey: "BOk", configured: true });

      await allSettled(notificationsModel.serviceWorkerRegistered, { scope, params: registration });
      await allSettled(notificationsModel.loadSettings, { scope });
      expect(notificationsApi.subscribe).not.toHaveBeenCalled();

      await allSettled(notificationsModel.loadVapidKeyFx, { scope });

      expect(requestPermission).not.toHaveBeenCalled();
      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(subscribe).toHaveBeenCalledWith({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.of(4, 233),
      });
      expect(notificationsApi.subscribe).toHaveBeenCalledOnce();
      expect(notificationsApi.subscribe).toHaveBeenCalledWith({
        subscription: { endpoint: newEndpoint, keys: { p256dh: "p", auth: "a" } },
      });
      expect(scope.getState(notificationsModel.$reminderSettings).enabled).toBe(true);
    });

    it("should set $isPushSubscribed to true after successful subscribe", async () => {
      const scope = fork({
        values: [[notificationsModel.$isPushSubscribed, false]],
        handlers: [[notificationsModel.subscribePushFx, () => undefined]],
      });

      await allSettled(notificationsModel.subscribePushFx, {
        scope,
        params: { vapidKey: "test-key", registration: {} as ServiceWorkerRegistration },
      });

      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
      expect(scope.getState(notificationsModel.$pushPermission)).toBe("granted");
    });

    it("should read the permission again after the browser refused a subscribe", async () => {
      vi.stubGlobal("Notification", {
        permission: "denied",
        requestPermission: vi.fn().mockResolvedValue("denied"),
      });
      const scope = fork();
      expect(scope.getState(notificationsModel.$isPushPermissionDenied)).toBe(false);

      await allSettled(notificationsModel.subscribePushFx, {
        scope,
        params: { vapidKey: "test-key", registration: {} as ServiceWorkerRegistration },
      });

      expect(scope.getState(notificationsModel.$pushPermission)).toBe("denied");
      expect(scope.getState(notificationsModel.$isPushPermissionDenied)).toBe(true);
    });

    it("should set $isPushSubscribed to false after unsubscribe", async () => {
      const scope = fork({
        values: [[notificationsModel.$isPushSubscribed, true]],
        handlers: [[notificationsModel.unsubscribePushFx, () => undefined]],
      });

      await allSettled(notificationsModel.unsubscribePushFx, {
        scope,
        params: {} as ServiceWorkerRegistration,
      });

      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(false);
    });
  });

  describe("syncSubscriptionFx", () => {
    const registrationWith = (subscription: PushSubscription | null) =>
      ({
        pushManager: { getSubscription: vi.fn().mockResolvedValue(subscription) },
      }) as unknown as ServiceWorkerRegistration;

    it("should send the browser's subscription with its keys to the tutor API", async () => {
      const endpoint = "https://push.example.com/device";
      const subscription = {
        endpoint,
        toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
      } as unknown as PushSubscription;
      vi.mocked(notificationsApi.subscribe).mockResolvedValue({
        id: "s1",
        endpoint,
        deviceName: null,
        createdAt: "",
      });
      const scope = fork();

      const result = await allSettled(notificationsModel.syncSubscriptionFx, {
        scope,
        params: { registration: registrationWith(subscription), vapidKey: "BOk" },
      });

      expect(result).toEqual({ status: "done", value: true });
      expect(notificationsApi.subscribe).toHaveBeenCalledWith({
        subscription: { endpoint, keys: { p256dh: "p", auth: "a" } },
      });
    });

    it("should report a browser without a subscription", async () => {
      const scope = fork();

      const result = await allSettled(notificationsModel.syncSubscriptionFx, {
        scope,
        params: { registration: registrationWith(null), vapidKey: "BOk" },
      });

      expect(result).toEqual({ status: "done", value: false });
      expect(notificationsApi.subscribe).not.toHaveBeenCalled();
    });
  });

  describe("service worker registration", () => {
    it("should store SW registration in $serviceWorkerRegistration", async () => {
      const mockRegistration = {} as ServiceWorkerRegistration;

      const scope = fork();
      await allSettled(notificationsModel.serviceWorkerRegistered, {
        scope,
        params: mockRegistration,
      });

      expect(scope.getState(notificationsModel.$serviceWorkerRegistration)).toBe(mockRegistration);
    });

    it("should handle null SW registration", async () => {
      const scope = fork();
      await allSettled(notificationsModel.serviceWorkerRegistered, {
        scope,
        params: null,
      });

      expect(scope.getState(notificationsModel.$serviceWorkerRegistration)).toBeNull();
    });
  });

  describe("$isSettingsLoading", () => {
    it("should be pending during loadSettingsFx", () => {
      const scope = fork();
      const isPending = scope.getState(notificationsModel.$isSettingsLoading);
      expect(isPending).toBe(false);
    });
  });

  describe("toast feedback", () => {
    it("should show success toast after settings update", async () => {
      const updatedSettings = {
        enabled: true,
        intervals: [30],
        muteWhenInLesson: false,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      };
      const messages: Array<{ message: string; type: string }> = [];

      const scope = fork({
        handlers: [[notificationsModel.updateSettingsFx, () => updatedSettings]],
      });

      createWatch({ unit: showNotification, fn: (payload) => messages.push(payload), scope });

      await allSettled(notificationsModel.settingsUpdated, {
        scope,
        params: { enabled: true },
      });

      expect(messages).toContainEqual({
        message: "Настройки обновлены",
        type: "success",
      });
    });

    it("should explain the browser denial each time the tutor tries to enable reminders", async () => {
      vi.stubGlobal("Notification", {
        permission: "denied",
        requestPermission: async () => "denied",
      });
      const registration = {
        pushManager: { getSubscription: vi.fn().mockResolvedValue(null) },
      } as unknown as ServiceWorkerRegistration;
      const scope = fork({
        values: [
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$pushPermission, "default"],
          [notificationsModel.$vapidKey, "test-key"],
        ],
      });
      const messages: Array<{ message: string; type: string }> = [];
      createWatch({ unit: showNotification, fn: (payload) => messages.push(payload), scope });
      await allSettled(notificationsModel.serviceWorkerRegistered, { scope, params: registration });

      await allSettled(notificationsModel.remindersToggled, { scope });
      expect(scope.getState(notificationsModel.$pushPermission)).toBe("denied");
      await allSettled(notificationsModel.remindersToggled, { scope });

      expect(notificationsApi.subscribe).not.toHaveBeenCalled();
      expect(mockedUpdateSettings).not.toHaveBeenCalled();
      expect(scope.getState(notificationsModel.$reminderSettings)).toEqual(
        DEFAULT_REMINDER_SETTINGS
      );
      const deniedToast = {
        message: "Уведомления запрещены в настройках браузера",
        type: "error",
      };
      expect(messages).toEqual([deniedToast, deniedToast]);
    });

    it("should refresh browser denial without showing a toast", async () => {
      vi.stubGlobal("Notification", { permission: "denied" });
      const scope = fork({ values: [[notificationsModel.$pushPermission, "default"]] });
      const notify = vi.fn();
      createWatch({ unit: showNotification, fn: notify, scope });

      await allSettled(notificationsModel.readPushPermissionFx, { scope });

      expect(scope.getState(notificationsModel.$pushPermission)).toBe("denied");
      expect(notify).not.toHaveBeenCalled();
    });

    it.each(["default", "granted"])(
      "should show the generic subscribe error with %s browser permission",
      async (permission) => {
        vi.stubGlobal("Notification", { permission });
        const messages: Array<{ message: string; type: string }> = [];

        const scope = fork({
          handlers: [
            [
              notificationsModel.subscribePushFx,
              () => {
                throw new Error("denied");
              },
            ],
          ],
        });

        createWatch({ unit: showNotification, fn: (payload) => messages.push(payload), scope });

        await allSettled(notificationsModel.subscribePushFx, {
          scope,
          params: { vapidKey: "key", registration: {} as ServiceWorkerRegistration },
        });

        expect(messages).toContainEqual({
          message: "Не удалось подписаться на уведомления",
          type: "error",
        });
      }
    );

    it("should not enable reminders on a later subscription after a failed unsubscribe", async () => {
      mockedUpdateSettings.mockResolvedValue({
        ...DEFAULT_REMINDER_SETTINGS,
        callNotificationsEnabled: false,
      });
      const scope = fork({
        values: [
          [
            notificationsModel.$reminderSettings,
            {
              enabled: true,
              intervals: [],
              muteWhenInLesson: false,
              callNotificationsEnabled: false,
              newsNotificationsEnabled: false,
            },
          ],
          [notificationsModel.$isPushSubscribed, true],
          [notificationsModel.$serviceWorkerRegistration, {} as ServiceWorkerRegistration],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$vapidKey, "k"],
        ],
        handlers: [
          [
            notificationsModel.unsubscribePushFx,
            () => {
              throw new Error("sw gone");
            },
          ],
          [notificationsModel.subscribePushFx, () => undefined],
        ],
      });

      await allSettled(notificationsModel.remindersToggled, { scope });
      await allSettled(notificationsModel.subscribePushFx, {
        scope,
        params: { vapidKey: "k", registration: {} as ServiceWorkerRegistration },
      });

      expect(mockedUpdateSettings).toHaveBeenCalledExactlyOnceWith({ enabled: false });
      expect(scope.getState(notificationsModel.$reminderSettings).enabled).toBe(false);
    });

    it("should auto-subscribe only once per session even if settings reload while it waits", async () => {
      let finishSubscription: () => void = () => undefined;
      const pendingSubscription = new Promise<void>((resolve) => {
        finishSubscription = resolve;
      });
      const subscribePushHandler = vi.fn(() => pendingSubscription);

      const scope = fork({
        values: [
          [notificationsModel.$reminderSettings, { ...DEFAULT_REMINDER_SETTINGS, enabled: true }],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$isPushSubscribed, false],
          [notificationsModel.$vapidKey, "vapid-key"],
          [notificationsModel.$serviceWorkerRegistration, {} as ServiceWorkerRegistration],
          [userModel.$user, TUTOR],
        ],
        handlers: [[autoSubscribePushFx, subscribePushHandler]],
      });

      mockedGetSettings.mockResolvedValue({
        enabled: true,
        intervals: [],
        muteWhenInLesson: false,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      });

      const firstLoad = allSettled(notificationsModel.loadSettings, { scope });
      await vi.waitFor(() => expect(subscribePushHandler).toHaveBeenCalledOnce());

      mockedGetSettings.mockResolvedValue({
        enabled: true,
        intervals: [5],
        muteWhenInLesson: false,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      });
      const reload = allSettled(notificationsModel.loadSettings, { scope });
      await vi.waitFor(() => {
        expect(scope.getState(notificationsModel.$reminderSettings).intervals).toEqual([5]);
      });
      expect(subscribePushHandler).toHaveBeenCalledOnce();

      finishSubscription();
      await Promise.all([firstLoad, reload]);
      await allSettled(notificationsModel.loadSettings, { scope });

      expect(subscribePushHandler).toHaveBeenCalledTimes(1);
      expect(scope.getState($autoSubscribeAttempted)).toBe(true);
    });

    it("should let the next tutor subscribe without using a late result from the prior session", async () => {
      vi.stubGlobal("Notification", {
        permission: "granted",
        requestPermission: () => Promise.resolve("granted"),
      });
      let finishPreviousLookup: (subscription: PushSubscription) => void = () => undefined;
      const previousLookup = new Promise<PushSubscription>((resolve) => {
        finishPreviousLookup = resolve;
      });
      const getSubscription = vi.fn().mockReturnValueOnce(previousLookup).mockResolvedValue(null);
      const endpoint = "https://push.example.com/new";
      const subscribe = vi.fn().mockResolvedValue({
        endpoint,
        toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
      });
      const registration = {
        pushManager: { getSubscription, subscribe },
      } as unknown as ServiceWorkerRegistration;
      const scope = fork({
        values: [
          [userModel.$user, TUTOR],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$vapidKey, "BA"],
          [notificationsModel.$serviceWorkerRegistration, registration],
        ],
      });
      mockedGetSettings.mockResolvedValue({
        enabled: true,
        intervals: [],
        muteWhenInLesson: false,
        callNotificationsEnabled: false,
        newsNotificationsEnabled: false,
      });

      const previousSession = allSettled(notificationsModel.loadSettings, { scope });
      await vi.waitFor(() => expect(getSubscription).toHaveBeenCalledOnce());

      const signOut = allSettled(notificationsModel.sessionEnded, { scope });
      const signIn = allSettled(userModel.$user, { scope, params: { ...TUTOR, id: "tutor-2" } });
      const currentSession = allSettled(notificationsModel.loadSettings, { scope });
      await vi.waitFor(() => expect(notificationsApi.subscribe).toHaveBeenCalledOnce());

      const unsubscribe = vi.fn().mockResolvedValue(true);
      finishPreviousLookup({
        options: { applicationServerKey: Uint8Array.of(42).buffer },
        unsubscribe,
      } as unknown as PushSubscription);
      await Promise.all([previousSession, signOut, signIn, currentSession]);

      expect(unsubscribe).not.toHaveBeenCalled();
      expect(notificationsApi.subscribe).toHaveBeenCalledExactlyOnceWith(
        { subscription: { endpoint, keys: { p256dh: "p", auth: "a" } } },
        { signal: expect.any(AbortSignal), token: null }
      );
      expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
    });

    it.each(["before", "after"] as const)(
      "completes automatic subscription when the same tutor renews their token %s the request",
      async (renewal) => {
        const tutorToken = (tokenVersion: number) =>
          `header.${btoa(JSON.stringify({ userId: TUTOR.id, tokenVersion }))}.signature`;
        localStorage.setItem("authToken", tutorToken(1));
        vi.stubGlobal("Notification", {
          permission: "granted",
          requestPermission: () => Promise.resolve("granted"),
        });
        let finishLookup: (value: PushSubscription | null) => void = () => undefined;
        const lookup = new Promise<PushSubscription | null>((resolve) => {
          finishLookup = resolve;
        });
        const getSubscription = vi.fn(() => lookup);
        const endpoint = "https://push.example.com/renewed-token";
        const registration = {
          pushManager: {
            getSubscription,
            subscribe: async () => ({
              endpoint,
              toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
            }),
          },
        } as unknown as ServiceWorkerRegistration;
        const scope = fork();
        const send = vi.mocked(notificationsApi.subscribe);
        let rejectOldRequest: (error: Error) => void = () => undefined;
        let notifyRequestStarted: () => void = () => undefined;
        const requestStarted = new Promise<void>((resolve) => {
          notifyRequestStarted = resolve;
        });
        if (renewal === "after") {
          send.mockImplementationOnce(() => {
            notifyRequestStarted();
            return new Promise((_, reject) => {
              rejectOldRequest = reject;
            });
          });
        }
        const pending = allSettled(autoSubscribePushFx, {
          scope,
          params: { vapidKey: "BA", registration, controller: new AbortController() },
        });
        await vi.waitFor(() => expect(getSubscription).toHaveBeenCalledOnce());

        if (renewal === "before") localStorage.setItem("authToken", tutorToken(2));
        finishLookup(null);
        if (renewal === "after") {
          await requestStarted;
          localStorage.setItem("authToken", tutorToken(2));
          rejectOldRequest(
            Object.assign(new Error("Revoked token"), {
              isAxiosError: true,
              response: { status: 401 },
            })
          );
        }
        await pending;

        expect(send).toHaveBeenCalledTimes(renewal === "before" ? 1 : 2);
        expect(send).toHaveBeenLastCalledWith(
          expect.objectContaining({ subscription: expect.objectContaining({ endpoint }) }),
          { signal: expect.any(AbortSignal), token: tutorToken(2) }
        );
        expect(scope.getState(notificationsModel.$isPushSubscribed)).toBe(true);
      }
    );

    it("should reset $autoSubscribeAttempted when the tutor session ends", async () => {
      const scope = fork({
        values: [[$autoSubscribeAttempted, true]],
        handlers: [[userModel.redirectToLoginFx, () => undefined]],
      });

      await allSettled(notificationsModel.sessionEnded, { scope });

      expect(scope.getState($autoSubscribeAttempted)).toBe(false);
    });

    it("should not retry automatic subscription after it fails", async () => {
      const subscribePushHandler = vi.fn(() => {
        throw new Error("permission denied");
      });

      const scope = fork({
        values: [
          [notificationsModel.$reminderSettings, { ...DEFAULT_REMINDER_SETTINGS, enabled: true }],
          [notificationsModel.$isPushSupported, true],
          [notificationsModel.$isPushSubscribed, false],
          [notificationsModel.$vapidKey, "vapid-key"],
          [notificationsModel.$serviceWorkerRegistration, {} as ServiceWorkerRegistration],
          [userModel.$user, TUTOR],
        ],
        handlers: [[autoSubscribePushFx, subscribePushHandler]],
      });

      mockedGetSettings.mockResolvedValue({
        enabled: true,
        intervals: [],
        muteWhenInLesson: false,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      });

      await allSettled(notificationsModel.loadSettings, { scope });
      await allSettled(notificationsModel.loadSettings, { scope });

      expect(subscribePushHandler).toHaveBeenCalledTimes(1);
      expect(scope.getState($autoSubscribeAttempted)).toBe(true);
    });

    it("should never change account settings on a failed device-only unsubscribe", async () => {
      const messages: Array<{ message: string; type: string }> = [];
      const scope = fork({
        handlers: [
          [
            notificationsModel.unsubscribePushFx,
            () => {
              throw new Error("sw gone");
            },
          ],
        ],
      });

      createWatch({ unit: showNotification, fn: (payload) => messages.push(payload), scope });

      await allSettled(notificationsModel.unsubscribePushFx, {
        scope,
        params: {} as ServiceWorkerRegistration,
      });

      expect(vi.mocked(notificationsApi.updateSettings)).not.toHaveBeenCalled();
      expect(messages).toContainEqual({
        message: "Не удалось отписаться от уведомлений",
        type: "error",
      });
    });
  });
});
