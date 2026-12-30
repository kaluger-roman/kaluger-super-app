import { allSettled, createWatch, fork } from "effector";
import type { Scope } from "effector";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";

import { notificationsModel, studentUserModel, userModel } from "@entities";
import { browserSessionModel, getStudentToken } from "@shared";

import { server } from "../../../../__tests__/mocks/server";
import { LOGOUT_CLEANUP_TIMEOUT_MS } from "../sessionCleanup.constants";
import { withTimeout } from "../sessionCleanup.helpers";
import * as sessionCleanupModel from "../sessionCleanup.model";

const ENDPOINT = "https://push.example.com/device-1";

const deviceWith = (subscribed: boolean) => {
  const subscription = { endpoint: ENDPOINT, unsubscribe: vi.fn().mockResolvedValue(true) };
  const registration = {
    pushManager: { getSubscription: vi.fn().mockResolvedValue(subscribed ? subscription : null) },
  } as unknown as ServiceWorkerRegistration;
  return { subscription, registration };
};

const recordUnsubscribes = (path: string) => {
  const calls: { endpoint: string; authorized: boolean }[] = [];
  server.use(
    http.delete(`*/api/${path}`, async ({ request }) => {
      const { endpoint } = (await request.json()) as { endpoint: string };
      calls.push({ endpoint, authorized: request.headers.has("Authorization") });
      return HttpResponse.json({ message: "Подписка удалена" });
    })
  );
  return calls;
};

const watchUnit = (unit: Parameters<typeof createWatch>[0]["unit"], scope: Scope) => {
  const fn = vi.fn();
  createWatch({ unit, fn, scope });
  return fn;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("features/logoutConfirmation/models/sessionCleanup.model", () => {
  it("drops the local subscription after session expiry without sending a stale credential", async () => {
    const tutorRequests = recordUnsubscribes("push/unsubscribe");
    const studentRequests = recordUnsubscribes("student-push/unsubscribe");
    const { subscription, registration } = deviceWith(true);
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    await allSettled(browserSessionModel.sessionExpired, {
      scope,
      params: { role: "tutor", token: "expired", id: "old" },
    });
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    expect(tutorRequests).toEqual([]);
    expect(studentRequests).toEqual([]);
  });

  it("retries a failed native unsubscribe after expiry without transmitting an expired token", async () => {
    const calls = recordUnsubscribes("push/unsubscribe");
    const { subscription, registration } = deviceWith(true);
    subscription.unsubscribe.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    await allSettled(browserSessionModel.sessionExpired, {
      scope,
      params: { role: "tutor", token: "expired", id: "old" },
    });
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([]);
  });

  it("does not remove a new account's local subscription on late expiry", async () => {
    const { subscription, registration } = deviceWith(true);
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    vi.spyOn(registration.pushManager, "getSubscription").mockImplementation(async () => {
      localStorage.setItem(
        "appSession",
        JSON.stringify({ role: "student", token: "next", id: "next-id" })
      );
      return subscription as unknown as PushSubscription;
    });
    await allSettled(browserSessionModel.sessionExpired, {
      scope,
      params: { role: "tutor", token: "expired", id: "old" },
    });
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
  });

  it("should remove the tutor's device subscription with the token still set, then log out", async () => {
    localStorage.setItem("authToken", "tutor-token");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls = recordUnsubscribes("push/unsubscribe");
    const { subscription, registration } = deviceWith(true);
    const scope = fork({
      values: [[notificationsModel.$serviceWorkerRegistration, registration]],
      handlers: [[userModel.getProfileFx, () => null]],
    });
    await allSettled(browserSessionModel.restoreSessionFx, {
      scope,
      params: { role: "tutor", activate: true },
    });
    const loggedOut = watchUnit(userModel.logoutUser, scope);

    await allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });

    expect(calls).toEqual([{ endpoint: ENDPOINT, authorized: true }]);
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
    expect(loggedOut).toHaveBeenCalledTimes(1);
  });

  it("should remove the student's device subscription, then log the student out", async () => {
    localStorage.setItem("studentToken", "student-token");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls = recordUnsubscribes("student-push/unsubscribe");
    const { subscription, registration } = deviceWith(true);
    const scope = fork({
      values: [[notificationsModel.$serviceWorkerRegistration, registration]],
      handlers: [
        [studentUserModel.getCurrentStudentFx, () => null],
        [studentUserModel.studentLogoutFx, () => undefined],
      ],
    });
    await allSettled(browserSessionModel.restoreSessionFx, {
      scope,
      params: { role: "student", activate: true },
    });
    const loggedOut = watchUnit(studentUserModel.studentLoggedOut, scope);

    await allSettled(sessionCleanupModel.studentLogoutRequested, { scope });

    expect(calls).toEqual([{ endpoint: ENDPOINT, authorized: true }]);
    expect(getStudentToken()).toBeNull();
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
    expect(loggedOut).toHaveBeenCalledTimes(1);
  });

  it("should log out without requests on a device without a subscription", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { registration } = deviceWith(false);
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    const loggedOut = watchUnit(userModel.logoutUser, scope);

    await allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });

    expect(loggedOut).toHaveBeenCalledTimes(1);
  });

  it("should still log out and drop the browser subscription when the server fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    server.use(
      http.delete("*/api/push/unsubscribe", () =>
        HttpResponse.json({ error: "Подписка не найдена" }, { status: 404 })
      )
    );
    const { subscription, registration } = deviceWith(true);
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    const loggedOut = watchUnit(userModel.logoutUser, scope);

    await allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });

    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
    expect(loggedOut).toHaveBeenCalledTimes(1);
  });

  it("drops the browser subscription while the server is still processing the logout cleanup", async () => {
    const { subscription, registration } = deviceWith(true);
    const requestReceived = vi.fn();
    let reply: () => void = () => undefined;
    const responsePending = new Promise<void>((resolve) => {
      reply = resolve;
    });
    server.use(
      http.delete("*/api/push/unsubscribe", async () => {
        requestReceived();
        await responsePending;
        return HttpResponse.json({ message: "Подписка удалена" });
      })
    );
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    const loggedOut = watchUnit(userModel.logoutUser, scope);

    const logout = allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });
    try {
      await vi.waitFor(() => expect(requestReceived).toHaveBeenCalledOnce());
      expect(subscription.unsubscribe).toHaveBeenCalledOnce();
      expect(loggedOut).not.toHaveBeenCalled();
    } finally {
      reply();
      await logout;
    }
    expect(loggedOut).toHaveBeenCalledOnce();
  });

  it("keeps the active account's device subscription when the logout session is replaced", async () => {
    localStorage.setItem("authToken", "tutor-token");
    const calls = recordUnsubscribes("push/unsubscribe");
    const { subscription, registration } = deviceWith(true);
    let finishLookup: (value: PushSubscription) => void = () => undefined;
    const lookup = new Promise<PushSubscription>((resolve) => {
      finishLookup = resolve;
    });
    const getSubscription = vi
      .spyOn(registration.pushManager, "getSubscription")
      .mockReturnValue(lookup);
    const scope = fork({
      values: [[notificationsModel.$serviceWorkerRegistration, registration]],
      handlers: [[userModel.getProfileFx, () => null]],
    });
    await allSettled(browserSessionModel.restoreSessionFx, {
      scope,
      params: { role: "tutor", activate: true },
    });
    const loggedOut = watchUnit(userModel.logoutUser, scope);

    const logout = allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });
    await vi.waitFor(() => expect(getSubscription).toHaveBeenCalledOnce());
    localStorage.setItem(
      "appSession",
      JSON.stringify({ role: "student", token: "next-token", id: "next-id" })
    );
    finishLookup(subscription as unknown as PushSubscription);
    await logout;

    expect(calls).toEqual([]);
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    expect(loggedOut).not.toHaveBeenCalled();
  });

  it("should not wait for a hanging cleanup longer than the limit", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const registration = {
      pushManager: { getSubscription: () => new Promise(() => undefined) },
    } as unknown as ServiceWorkerRegistration;
    const scope = fork({ values: [[notificationsModel.$serviceWorkerRegistration, registration]] });
    const loggedOut = watchUnit(userModel.logoutUser, scope);

    void allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });
    await vi.advanceTimersByTimeAsync(LOGOUT_CLEANUP_TIMEOUT_MS - 1);
    expect(loggedOut).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(loggedOut).toHaveBeenCalledTimes(1);
  });

  it("can finish local cleanup after logout when the browser returns a subscription late", async () => {
    localStorage.setItem("authToken", "tutor-token");
    const calls = recordUnsubscribes("push/unsubscribe");
    const { subscription, registration } = deviceWith(true);
    let finishLookup: (value: PushSubscription) => void = () => undefined;
    const lookup = new Promise<PushSubscription>((resolve) => {
      finishLookup = resolve;
    });
    vi.spyOn(registration.pushManager, "getSubscription").mockReturnValue(lookup);
    const scope = fork({
      values: [[notificationsModel.$serviceWorkerRegistration, registration]],
      handlers: [[userModel.getProfileFx, () => null]],
    });
    await allSettled(browserSessionModel.restoreSessionFx, {
      scope,
      params: { role: "tutor", activate: true },
    });
    vi.useFakeTimers();

    void allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });
    await vi.advanceTimersByTimeAsync(LOGOUT_CLEANUP_TIMEOUT_MS);

    await vi.waitFor(() => expect(scope.getState(browserSessionModel.$tabSession)).toBeNull());
    expect(subscription.unsubscribe).not.toHaveBeenCalled();

    finishLookup(subscription as unknown as PushSubscription);
    await vi.advanceTimersByTimeAsync(0);

    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });

  it.each([
    ["tutor", sessionCleanupModel.tutorLogoutConfirmed],
    ["student", sessionCleanupModel.studentLogoutRequested],
  ] as const)("should announce the %s logout before the session ends", async (role, unit) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const scope = fork({ handlers: [[studentUserModel.studentLogoutFx, () => undefined]] });
    const started = watchUnit(sessionCleanupModel.logoutStarted, scope);
    const loggedOut = vi.fn();
    createWatch({ unit: userModel.logoutUser, fn: loggedOut, scope });
    createWatch({ unit: studentUserModel.studentLoggedOut, fn: loggedOut, scope });

    await allSettled(unit, { scope });

    expect(started).toHaveBeenCalledTimes(1);
    expect(started).toHaveBeenCalledWith(role);
    expect(started.mock.invocationCallOrder[0]).toBeLessThan(loggedOut.mock.invocationCallOrder[0]);
  });

  it("ignores an old tutor logout after the student signed in during cleanup", async () => {
    localStorage.setItem("authToken", "tutor-token");
    const tutorSession = { role: "tutor", token: "tutor-token", id: null } as const;
    let finishCleanup: () => void = () => undefined;
    const cleanup = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishCleanup = resolve;
        })
    );
    const scope = fork({
      values: [[browserSessionModel.$tabSession, tutorSession]],
      handlers: [[sessionCleanupModel.cleanupFx, cleanup]],
    });
    const loggedOut = watchUnit(userModel.logoutUser, scope);
    const logout = allSettled(sessionCleanupModel.tutorLogoutConfirmed, { scope });
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalled());

    await allSettled(browserSessionModel.signInFx, {
      scope: fork({ handlers: [[notificationsModel.loadVapidKeyFx, () => "test-vapid-key"]] }),
      params: {
        role: "student",
        flow: "login",
        token: "student-token",
        student: {
          id: "student",
          email: "student@example.test",
          name: "Student",
          isEmailVerified: true,
          tutor: { name: "Tutor" },
        },
      },
    });
    finishCleanup();
    await logout;

    expect(loggedOut).not.toHaveBeenCalled();
    expect(getStudentToken()).toBe("student-token");
  });

  it("should ignore a second logout press while the first one is cleaning up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const scope = fork({ handlers: [[studentUserModel.studentLogoutFx, () => undefined]] });
    const loggedOut = watchUnit(studentUserModel.studentLoggedOut, scope);

    await Promise.all([
      allSettled(sessionCleanupModel.studentLogoutRequested, { scope }),
      allSettled(sessionCleanupModel.studentLogoutRequested, { scope }),
    ]);

    expect(loggedOut).toHaveBeenCalledTimes(1);
  });
});

describe("withTimeout", () => {
  it("should pass the result and the error of a quick promise through", async () => {
    await expect(withTimeout(Promise.resolve(5), 100)).resolves.toBe(5);
    await expect(withTimeout(Promise.reject(new Error("boom")), 100)).rejects.toThrow("boom");
  });
});
