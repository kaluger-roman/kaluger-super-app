import { fork, allSettled, scopeBind } from "effector";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { articleModel, newsReadModel } from "@entities/news";
import { newsDeviceModel, notificationsModel } from "@entities/notifications";
import { studentUserModel } from "@entities/studentUser";
import { userModel } from "@entities/user";
import { adminAuthModel, adminDataModel } from "@features/admin";
import { incomeHistoryModel, incomeHistoryReloadModel } from "@pages/ReportsPage";
import { adminApiMethods } from "@shared";

import { BLOCKING_OVERLAY_DELAY_MS } from "../blocking.constants";
import { $isBlocking, $isBlockingVisible, RouteChunkGate } from "../blocking.model";

describe("app/model/blocking.model — $isBlocking", () => {
  it("blocks while studentUserModel.getCurrentStudentFx is pending (regression: профиль ученика грузился без global overlay)", async () => {
    const scope = fork({
      handlers: [[studentUserModel.getCurrentStudentFx, () => new Promise(() => undefined)]],
    });

    expect(scope.getState($isBlocking)).toBe(false);

    void allSettled(studentUserModel.getCurrentStudentFx, { scope });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(scope.getState($isBlocking)).toBe(true);
  });

  it("blocks for an explicit news device verification but not background confirmation", async () => {
    const registration = {} as ServiceWorkerRegistration;
    const background = fork({
      handlers: [[newsDeviceModel.checkNewsDeviceFx, () => new Promise(() => undefined)]],
    });
    void allSettled(newsDeviceModel.checkNewsDeviceFx, {
      scope: background,
      params: { registration },
    });
    expect(background.getState($isBlocking)).toBe(false);
    const manual = fork({
      handlers: [[newsDeviceModel.checkNewsDeviceFx, () => new Promise(() => undefined)]],
    });
    void allSettled(newsDeviceModel.checkNewsDeviceManualFx, {
      scope: manual,
      params: { registration },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(manual.getState($isBlocking)).toBe(true);
  });

  it("blocks manual notification settings retries and leaves background settings loading non-blocking", async () => {
    const pending = () => new Promise(() => undefined);
    const background = fork({ handlers: [[notificationsModel.loadSettingsFx, pending]] });
    void allSettled(notificationsModel.loadSettings, { scope: background });
    expect(background.getState($isBlocking)).toBe(false);
    for (const action of [notificationsModel.reloadSettings, notificationsModel.retryUnsubscribe]) {
      const manual = fork({ handlers: [[notificationsModel.loadSettingsFx, pending]] });
      void allSettled(action, { scope: manual });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(manual.getState($isBlocking)).toBe(true);
    }
  });

  it("blocks manual news read and article refresh requests while background ones are non-blocking", async () => {
    const handler = () => new Promise(() => undefined);
    const badge = fork({ handlers: [[newsReadModel.checkUnreadFx, handler]] });
    void allSettled(newsReadModel.checkUnread, { scope: badge });
    expect(badge.getState($isBlocking)).toBe(false);
    const manualBadge = fork({ handlers: [[newsReadModel.checkUnreadFx, handler]] });
    void allSettled(newsReadModel.checkUnreadManually, { scope: manualBadge });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(manualBadge.getState($isBlocking)).toBe(true);

    const automatic = fork({ handlers: [[articleModel.loadArticleFx, handler]] });
    void allSettled(articleModel.loadArticleFx, {
      scope: automatic,
      params: { id: "n-example", background: true },
    });
    expect(automatic.getState($isBlocking)).toBe(false);
    const manual = fork({ handlers: [[articleModel.loadArticleFx, handler]] });
    void allSettled(articleModel.loadArticleFx, {
      scope: manual,
      params: { id: "n-example", background: true, manual: true },
    });
    expect(manual.getState($isBlocking)).toBe(true);
  });

  it("blocks while the first income history page is loading", async () => {
    const scope = fork({
      handlers: [[incomeHistoryModel.loadIncomeHistoryFx, () => new Promise(() => undefined)]],
    });

    void allSettled(incomeHistoryModel.loadIncomeHistoryFx, {
      scope,
      params: { startDate: "a", endDate: "b", version: 1 },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(scope.getState($isBlocking)).toBe(true);
  });

  it("blocks while a lesson opened from the income history is loading", async () => {
    const scope = fork({
      handlers: [[incomeHistoryReloadModel.openLessonFx, () => new Promise(() => undefined)]],
    });

    void allSettled(incomeHistoryReloadModel.openLessonFx, {
      scope,
      params: { id: "lesson-1", version: 1 },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(scope.getState($isBlocking)).toBe(true);
  });

  it("does not block while the next income history page is loading (FR-013c)", async () => {
    const scope = fork({
      values: [[incomeHistoryModel.$historyVersion, 1]],
      handlers: [[incomeHistoryModel.loadNextPageFx, () => new Promise(() => undefined)]],
    });

    void allSettled(incomeHistoryModel.loadNextPageFx, {
      scope,
      params: { startDate: "a", endDate: "b", before: "2026-09-20", version: 1 },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(scope.getState(incomeHistoryModel.$isNextPageLoading)).toBe(true);
    expect(scope.getState($isBlocking)).toBe(false);
  });
});

describe("app/model/blocking.model — $isBlockingVisible (300ms delayed overlay)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the admin page usable during a delayed overview refresh", async () => {
    const overview = { usersCount: 5, studentsCount: 10, lessonsCount: 100, serverUptime: 3600 };
    const refresh = vi
      .spyOn(adminApiMethods, "getOverview")
      .mockImplementation(() => new Promise(() => undefined));
    const scope = fork({
      values: [
        [adminAuthModel.$adminToken, "test-admin-session"],
        [adminDataModel.$overview, overview],
      ],
    });
    const open = scopeBind(adminDataModel.AdminOverviewGate.open, { scope });
    const close = scopeBind(adminDataModel.AdminOverviewGate.close, { scope });

    try {
      open({});
      await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS + 1);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(scope.getState($isBlockingVisible)).toBe(false);
    } finally {
      close({});
      refresh.mockRestore();
    }
  });

  const forkBlockingScope = () => {
    let resolveRequest: () => void = () => undefined;
    const scope = fork({
      handlers: [
        [
          studentUserModel.studentLogoutFx,
          () =>
            new Promise<void>((resolve) => {
              resolveRequest = resolve;
            }),
        ],
      ],
    });

    void allSettled(studentUserModel.studentLogoutFx, { scope, params: "student-token" });

    return { scope, resolveRequest: () => resolveRequest() };
  };

  it("never shows the overlay when the request finishes before the threshold", async () => {
    const { scope, resolveRequest } = forkBlockingScope();
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlocking)).toBe(true);
    expect(scope.getState($isBlockingVisible)).toBe(false);

    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS - 50);
    resolveRequest();
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlocking)).toBe(false);

    // Run well past the threshold — a finished request must not reveal it later.
    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS);

    expect(scope.getState($isBlockingVisible)).toBe(false);
  });

  it("shows the overlay once the request stays pending past the threshold", async () => {
    const { scope } = forkBlockingScope();
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlockingVisible)).toBe(false);

    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS - 50);

    expect(scope.getState($isBlockingVisible)).toBe(false);

    await vi.advanceTimersByTimeAsync(100);

    expect(scope.getState($isBlockingVisible)).toBe(true);
  });

  it.each([
    ["keeps the main screen usable when automatic push subscription stalls", false],
    ["shows the overlay while the user is enabling reminders manually", true],
  ])("%s", async (_title, blocks) => {
    vi.stubGlobal("Notification", {
      permission: "granted",
      requestPermission: () => Promise.resolve("granted"),
    });
    const subscribe = vi.fn(() => new Promise<PushSubscription>(() => undefined));
    const registration = {
      pushManager: { getSubscription: () => Promise.resolve(null), subscribe },
    } as unknown as ServiceWorkerRegistration;
    const settings = {
      enabled: !blocks,
      intervals: [5],
      muteWhenInLesson: false,
      callNotificationsEnabled: false,
      newsNotificationsEnabled: false,
    };
    const scope = fork({
      values: [
        [
          userModel.$user,
          {
            id: "tutor-1",
            name: "Анна",
            email: "anna@example.com",
            createdAt: "2026-01-01T00:00:00Z",
            isEmailVerified: true,
            taxEnabled: false,
          },
        ],
        [notificationsModel.$isPushSupported, true],
        [notificationsModel.$pushPermission, "granted"],
        [notificationsModel.$vapidKey, "BA"],
        [notificationsModel.$reminderSettings, settings],
      ],
      handlers: [[notificationsModel.loadSettingsFx, () => settings]],
    });
    await allSettled(notificationsModel.serviceWorkerRegistered, { scope, params: registration });

    const trigger = blocks ? notificationsModel.remindersToggled : notificationsModel.loadSettings;
    void allSettled(trigger, { scope });
    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS + 50);

    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(scope.getState($isBlockingVisible)).toBe(blocks);
    expect(scope.getState($isBlocking)).toBe(blocks);
  });

  it("does not reveal the overlay from a timer scheduled by a previous fast request (regression: back-to-back requests flashed the overlay early)", async () => {
    const { scope, resolveRequest } = forkBlockingScope();
    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS - 50);

    resolveRequest();
    await vi.advanceTimersByTimeAsync(10);

    expect(scope.getState($isBlocking)).toBe(false);

    void allSettled(studentUserModel.studentLogoutFx, { scope, params: "student-token" });
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlocking)).toBe(true);

    // 100ms after the second request started — the first request's timer
    // has expired by now and must not have fired the overlay.
    await vi.advanceTimersByTimeAsync(100);

    expect(scope.getState($isBlockingVisible)).toBe(false);

    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS);

    expect(scope.getState($isBlockingVisible)).toBe(true);
  });

  it("hides the overlay immediately once the request finishes", async () => {
    const { scope, resolveRequest } = forkBlockingScope();
    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS + 50);

    expect(scope.getState($isBlockingVisible)).toBe(true);

    resolveRequest();
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlocking)).toBe(false);
    expect(scope.getState($isBlockingVisible)).toBe(false);
  });

  it("treats a lazy route chunk load like any blocking request (regression: route fallback rendered a second Backdrop that stacked dim layers)", async () => {
    const scope = fork();

    void allSettled(RouteChunkGate.open, { scope, params: {} });
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlocking)).toBe(true);
    expect(scope.getState($isBlockingVisible)).toBe(false);

    await vi.advanceTimersByTimeAsync(BLOCKING_OVERLAY_DELAY_MS + 50);

    expect(scope.getState($isBlockingVisible)).toBe(true);

    void allSettled(RouteChunkGate.close, { scope, params: {} });
    await vi.advanceTimersByTimeAsync(0);

    expect(scope.getState($isBlocking)).toBe(false);
    expect(scope.getState($isBlockingVisible)).toBe(false);
  });
});
