import type { PropsWithChildren } from "react";

import { act, render, waitFor } from "@testing-library/react";
import { allSettled, createWatch, fork } from "effector";
import { Provider } from "effector-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studentUserModel, userModel } from "@entities";
import {
  browserSessionModel,
  getTabRequestSession,
  getTabRequestSignal,
  readBrowserSession,
  readTabSessionId,
  rememberTabSessionId,
  SESSION_REPLACED_KEY,
} from "@shared";
import type { BrowserSession } from "@shared";

import { SESSION_STORAGE_KEY } from "../../shared/auth/testSeams.helpers";
import { App } from "../App";
import { appInitModel, studentWebSocketModel, webSocketModel } from "../model";

vi.mock("../components", () => {
  const renderChildren = ({ children }: PropsWithChildren) => <>{children}</>;
  return {
    AppContent: () => null,
    AppFrame: renderChildren,
    AppLoadingScreen: () => null,
    InstallPrompt: () => null,
    OfflineIndicator: () => null,
    PullToRefresh: renderChildren,
    SessionElsewhereBanner: () => null,
  };
});

const tutorSession = { role: "tutor", token: "token-1", id: "session-1" } satisfies BrowserSession;
const studentSession = {
  role: "student",
  token: "student-token",
  id: "student",
} satisfies BrowserSession;

const storeSession = (session: BrowserSession | null) => {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
};

const stopObserving: Array<() => void> = [];

const openApp = async (session: BrowserSession | null, pathname = "/dashboard") => {
  storeSession(session);
  window.history.replaceState(null, "", pathname);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const replaceLocation = vi.spyOn(window.location, "replace").mockImplementation(() => undefined);
  const profileSession = vi.fn(getTabRequestSession);
  const readProfile = () => {
    profileSession();
    return null;
  };
  const scope = fork({
    handlers: [
      [userModel.getProfileFx, readProfile],
      [studentUserModel.getCurrentStudentFx, readProfile],
      [studentUserModel.studentLogoutFx, () => undefined],
    ],
  });
  const resumed = vi.fn(() => scope.getState(browserSessionModel.$tabSession));
  stopObserving.push(createWatch({ unit: appInitModel.appResumed, scope, fn: resumed }));

  render(
    <Provider value={scope}>
      <App />
    </Provider>
  );
  await waitFor(() => expect(scope.getState(appInitModel.$appInitialized)).toBe(true));

  return { scope, resumed, replaceLocation, profileSession };
};

const mockSessionLock = (run: (callback: () => unknown) => Promise<unknown>) => {
  const request = vi.fn(
    (name: string, options: LockOptions | LockGrantedCallback, callback?: LockGrantedCallback) => {
      const grant = typeof options === "function" ? options : callback;
      return run(() => grant?.({ name, mode: "exclusive" }));
    }
  );
  vi.spyOn(navigator, "locks", "get").mockReturnValue({ request, query: async () => ({}) });
  return request;
};

const deferSessionCheck = () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const request = mockSessionLock(async (callback) => {
    await gate;
    return callback();
  });
  return { request, release };
};

const signalVisible = () => document.dispatchEvent(new Event("visibilitychange"));
const signalFocus = () => window.dispatchEvent(new Event("focus"));
const signalRestored = () =>
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));

afterEach(() => {
  stopObserving.splice(0).forEach((stop) => stop());
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("restoring the app's foreground session", () => {
  it("waits for reconciliation and applies a rotated token before refreshing once", async () => {
    const { resumed, replaceLocation } = await openApp(tutorSession);
    const { request, release } = deferSessionCheck();
    const rotated = { ...tutorSession, token: "token-2" };
    storeSession(rotated);

    await act(async () => {
      signalVisible();
      signalFocus();
      signalRestored();
    });
    expect(resumed).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);

    await act(async () => release());

    expect(resumed).toHaveBeenCalledTimes(1);
    expect(resumed).toHaveLastReturnedWith(rotated);
    expect(getTabRequestSession()).toEqual(rotated);
    expect(replaceLocation).not.toHaveBeenCalled();
  });

  it("checks a focus-only return without refreshing the lesson list", async () => {
    const { scope, resumed, replaceLocation } = await openApp(tutorSession);
    const rotated = { ...tutorSession, token: "next-token" };
    storeSession(rotated);

    await act(async () => signalFocus());

    expect(scope.getState(browserSessionModel.$tabSession)).toEqual(rotated);
    expect(resumed).not.toHaveBeenCalled();
    expect(replaceLocation).not.toHaveBeenCalled();
  });

  it("reconciles once when focus arrives before the visibility event", async () => {
    const { resumed } = await openApp(tutorSession);
    const readVisibility = vi.spyOn(document, "visibilityState", "get");
    readVisibility.mockReturnValueOnce("hidden");
    await act(async () => signalVisible());
    const request = mockSessionLock(async (callback) => callback());

    await act(async () => {
      signalFocus();
      signalVisible();
    });

    expect(request).toHaveBeenCalledOnce();
    expect(resumed).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it.each([
    [tutorSession, "/reports", signalFocus, { ...tutorSession, id: "replacement" }],
    [studentSession, "/student/cabinet/schedule", signalRestored, null],
    [studentSession, "/student/cabinet/schedule", signalVisible, tutorSession],
  ] as const)(
    "clears a displaced $role tab before replacing the document",
    async (session, pathname, signal, stored) => {
      const { scope, resumed, replaceLocation } = await openApp(session, pathname);
      const requestSignal = getTabRequestSignal();
      const clearTab = vi.fn();
      stopObserving.push(
        createWatch({ unit: browserSessionModel.sessionEnded, scope, fn: clearTab })
      );
      const stateAtNavigation = vi.fn(() => ({
        tab: scope.getState(browserSessionModel.$tabSession),
        marker: readTabSessionId(),
        requestSession: getTabRequestSession(),
        requestAborted: requestSignal.aborted,
        cleared: clearTab.mock.calls.length,
      }));
      replaceLocation.mockImplementation(() => void stateAtNavigation());
      storeSession(stored);

      await act(async () => {
        signal();
      });

      expect(replaceLocation).toHaveBeenCalledExactlyOnceWith("/login");
      expect(clearTab).toHaveBeenCalledExactlyOnceWith(session.role);
      expect(stateAtNavigation).toHaveReturnedWith({
        tab: null,
        marker: "",
        requestSession: null,
        requestAborted: true,
        cleared: 1,
      });
      expect(resumed).not.toHaveBeenCalled();
      expect(readBrowserSession()).toEqual(stored);
    }
  );

  it("retires a hidden tab on a storage event without waiting for focus", async () => {
    const { scope, resumed, replaceLocation } = await openApp(studentSession);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    storeSession(tutorSession);

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: SESSION_STORAGE_KEY, storageArea: localStorage })
      );
    });

    expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
    expect(resumed).not.toHaveBeenCalled();
    expect(replaceLocation).toHaveBeenCalledExactlyOnceWith("/login");
  });

  it.each(["/login", "/register", "/student-invite/example"])(
    "keeps %s open when another tab signs in",
    async (pathname) => {
      const { scope, resumed, replaceLocation } = await openApp(null, pathname);
      storeSession(tutorSession);

      await act(async () => {
        signalFocus();
        signalVisible();
      });

      expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
      expect(scope.getState(browserSessionModel.$storedSession)).toEqual(tutorSession);
      expect(resumed).not.toHaveBeenCalled();
      expect(replaceLocation).not.toHaveBeenCalled();
    }
  );

  it("displaces an invalid tab before a Web Lock becomes available", async () => {
    const { resumed, replaceLocation } = await openApp(tutorSession);
    const { release } = deferSessionCheck();
    storeSession(studentSession);

    await act(async () => signalFocus());
    const navigatedBeforeUnlock = replaceLocation.mock.calls.length;
    await act(async () => release());

    expect(navigatedBeforeUnlock).toBe(1);
    expect(replaceLocation).toHaveBeenCalledExactlyOnceWith("/login");
    expect(resumed).not.toHaveBeenCalled();
  });

  it("reconciles an older bundle's logout after retiring the tab", async () => {
    localStorage.setItem("authToken", tutorSession.token);
    const { scope, resumed, replaceLocation } = await openApp({
      ...tutorSession,
      mirrorsLegacyToken: true,
    });
    const { release } = deferSessionCheck();
    localStorage.removeItem("authToken");

    await act(async () => signalFocus());
    const navigatedBeforeUnlock = replaceLocation.mock.calls.length;
    await act(async () => release());

    expect(navigatedBeforeUnlock).toBe(1);
    expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
    expect(resumed).not.toHaveBeenCalled();
    expect(readBrowserSession()).toBeNull();
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe("null");
  });

  it.each([false, true])(
    "opens a clean document for a different student (after logout: %s)",
    async (signOut) => {
      const { scope, replaceLocation } = await openApp(studentSession, "/login");
      const signedIn = vi.fn();
      stopObserving.push(createWatch({ unit: browserSessionModel.signedIn, scope, fn: signedIn }));

      if (signOut) {
        await act(async () => {
          await allSettled(browserSessionModel.signOutFx, { scope, params: studentSession });
        });
      }

      await act(async () => {
        await allSettled(browserSessionModel.signInFx, {
          scope,
          params: {
            role: "student",
            flow: "login",
            token: "next-student-token",
            student: {
              id: "next-student",
              name: "Student",
              email: "student@example.test",
              isEmailVerified: true,
              tutor: { name: "Tutor" },
            },
          },
        });
      });

      const stored = readBrowserSession();
      expect(stored).toMatchObject({ role: "student", token: "next-student-token" });
      expect(stored?.id).not.toBe(studentSession.id);
      expect(readTabSessionId()).toBe(stored?.id);
      expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
      expect(getTabRequestSession()).toBeNull();
      expect(signedIn).not.toHaveBeenCalled();
      expect(replaceLocation.mock.calls).toEqual(
        signOut ? [["/login"], ["/student/cabinet"]] : [["/student/cabinet"]]
      );
    }
  );

  it.each([
    [tutorSession, "/dashboard", "/login"],
    [studentSession, "/student/cabinet/schedule", "/login"],
    [tutorSession, "/student-invite/example", "/student-invite/example"],
  ] as const)(
    "replaces the document after signing out at %s",
    async (session, location, destination) => {
      const { scope, replaceLocation } = await openApp(session, location);

      await act(async () => {
        await allSettled(browserSessionModel.signOutFx, { scope, params: session });
      });

      expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
      expect(replaceLocation).toHaveBeenCalledExactlyOnceWith(destination);
    }
  );

  it.each(["/register", "/verify-email", "/forgot-password", "/reset-password?token=test-token"])(
    "keeps the public form %s open when the current session is lost",
    async (pathname) => {
      const { scope, replaceLocation } = await openApp(studentSession, pathname);
      storeSession(tutorSession);

      await act(async () => signalFocus());

      expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
      expect(scope.getState(browserSessionModel.$tabRequiresNewDocument)).toBe(true);
      expect(replaceLocation).not.toHaveBeenCalled();
    }
  );

  it("retires an expired document restored from browser history", async () => {
    const { scope, replaceLocation } = await openApp(studentSession, "/student/cabinet/schedule");
    storeSession(null);
    await act(async () => {
      await allSettled(browserSessionModel.sessionExpired, { scope, params: studentSession });
    });

    storeSession(tutorSession);
    await act(async () => signalRestored());

    expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
    expect(replaceLocation).toHaveBeenCalledExactlyOnceWith("/login");
    expect(readBrowserSession()).toEqual(tutorSession);
  });

  it("checks the current slot after an asynchronous reconciliation completes", async () => {
    const { resumed, replaceLocation } = await openApp(tutorSession);
    mockSessionLock(async (callback) => {
      const previous = callback();
      storeSession(null);
      return previous;
    });

    await act(async () => {
      signalFocus();
    });

    expect(resumed).not.toHaveBeenCalled();
    expect(replaceLocation).toHaveBeenCalledExactlyOnceWith("/login");
  });

  it.each([tutorSession, studentSession])(
    "binds the $role session before loading its profile",
    async (session) => {
      const { profileSession } = await openApp(session);

      expect(profileSession).toHaveReturnedWith(session);
    }
  );

  it("opens login without activating a shared session after a forced document navigation", async () => {
    sessionStorage.setItem(SESSION_REPLACED_KEY, "1");
    const { scope, profileSession } = await openApp(tutorSession, "/login");

    expect(scope.getState(browserSessionModel.$tabSession)).toBeNull();
    expect(getTabRequestSession()).toBeNull();
    expect(profileSession).not.toHaveBeenCalled();
    expect(readBrowserSession()).toEqual(tutorSession);
  });

  it.each([
    { expectedId: "", tab: null, profileReturns: [] },
    { expectedId: tutorSession.id, tab: null, profileReturns: [] },
    { expectedId: studentSession.id, tab: studentSession, profileReturns: [studentSession] },
  ])(
    "restores only the explicitly signed-in session across a document replacement ($expectedId)",
    async ({ expectedId, tab, profileReturns }) => {
      rememberTabSessionId(expectedId || null);
      const { scope, profileSession } = await openApp(studentSession, "/student/cabinet");

      expect(scope.getState(browserSessionModel.$tabSession)).toEqual(tab);
      expect(profileSession.mock.results.map(({ value }) => value)).toEqual(profileReturns);
      expect(readTabSessionId()).toBe(expectedId);
      expect(readBrowserSession()).toEqual(studentSession);
    }
  );

  it("replaces a previously displaced document restored from browser history", async () => {
    const { replaceLocation } = await openApp(tutorSession);
    storeSession(studentSession);
    await act(async () => {
      signalFocus();
    });
    expect(replaceLocation).toHaveBeenCalledExactlyOnceWith("/login");

    sessionStorage.clear();
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      signalRestored();
    });

    expect(replaceLocation).toHaveBeenCalledTimes(2);
    expect(replaceLocation).toHaveBeenLastCalledWith("/login");
    expect(readTabSessionId()).toBe("");
    expect(readBrowserSession()).toEqual(studentSession);
  });

  it.each([
    [tutorSession, webSocketModel.connectWebSocket],
    [studentSession, studentWebSocketModel.connectStudentWebSocket],
  ] as const)("keeps a displaced $role tab's socket closed", async (session, connect) => {
    const { scope } = await openApp(session);
    const WebSocket = vi.fn(
      class {
        readonly url: string;
        close = vi.fn();

        constructor(url: string) {
          this.url = url;
        }
      }
    );
    vi.stubGlobal("WebSocket", WebSocket);
    storeSession({ ...session, id: "replacement" });

    await act(async () => {
      await allSettled(connect, { scope });
    });

    expect(WebSocket).not.toHaveBeenCalled();
  });
});
