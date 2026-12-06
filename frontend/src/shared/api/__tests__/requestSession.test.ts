// @vitest-isolate: These tests replace the adapters of the shared Axios instances.
import { AxiosError, AxiosHeaders } from "axios";
import type { AxiosAdapter } from "axios";
import { createWatch } from "effector";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import {
  browserSessionModel,
  getTabRequestSignal,
  readTabSessionId,
  rememberTabSessionId,
} from "../../auth";
import type { BrowserSession } from "../../auth";
import { SESSION_STORAGE_KEY, setTabRequestSession } from "../../auth/testSeams.helpers";
import { authApi } from "../auth";
import { api } from "../base";
import { publicApi } from "../client";
import { lessonsApi } from "../lessons";
import { notificationsApi } from "../notifications";
import { studentAuthApi } from "../studentAuth";
import { studentApi } from "../studentBase";
import { studentCabinetApi } from "../studentCabinet";
import { studentPushApi } from "../studentPush";
import { studentsApi } from "../students";

const defaultTutorAdapter = api.defaults.adapter;
const defaultStudentAdapter = studentApi.defaults.adapter;
const defaultPublicAdapter = publicApi.defaults.adapter;

const respond: AxiosAdapter = async (config) => ({
  config,
  data: {},
  status: 200,
  statusText: "OK",
  headers: new AxiosHeaders(),
});

const storeSession = (session: BrowserSession) => {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
};

const pause = () => {
  let release: () => void = () => undefined;
  const resumed = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { resumed, release };
};

const deferResponse = (status = 200) => {
  const { resumed, release } = pause();
  const adapter = vi.fn<AxiosAdapter>(async (config) => {
    await resumed;
    const response = { ...(await respond(config)), status };
    if (status === 401)
      throw new AxiosError("Unauthorized", AxiosError.ERR_BAD_REQUEST, config, undefined, response);
    return response;
  });
  return { adapter, finish: release };
};

afterEach(() => {
  api.defaults.adapter = defaultTutorAdapter;
  studentApi.defaults.adapter = defaultStudentAdapter;
  publicApi.defaults.adapter = defaultPublicAdapter;
});

describe.each([
  {
    role: "tutor",
    client: api,
    load: lessonsApi.getAll,
    write: () => studentsApi.delete("record-marker"),
  },
  {
    role: "student",
    client: studentApi,
    load: studentCabinetApi.getLessonsByWeek,
    write: () => studentPushApi.unsubscribe("device-marker"),
  },
] as const)("$role requests", ({ role, client, load, write }) => {
  const session = { role, token: "credential-marker", id: "session-marker" };

  it("requires the tab to adopt the browser session before calling a private API", async () => {
    storeSession(session);
    const adapter = vi.fn(respond);
    client.defaults.adapter = adapter;

    await expect(load()).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(adapter).not.toHaveBeenCalled();
  });

  it("cancels a write before dispatch when the shared session has ended", async () => {
    storeSession(session);
    setTabRequestSession(session);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    const adapter = vi.fn(respond);
    client.defaults.adapter = adapter;

    await expect(write()).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(adapter).not.toHaveBeenCalled();
  });

  it("uses the current token after the browser rotates a matching session", async () => {
    storeSession(session);
    setTabRequestSession(session);
    const adapter = vi.fn(respond);
    client.defaults.adapter = adapter;
    storeSession({ ...session, token: "renewed-credential-marker" });

    await load();

    expect(adapter.mock.calls[0]?.[0].headers.get("Authorization")).toBe(
      "Bearer renewed-credential-marker"
    );
  });

  it("discards a pending read when the shared session changes", async () => {
    storeSession(session);
    setTabRequestSession(session);
    const { adapter, finish } = deferResponse();
    client.defaults.adapter = adapter;

    const result = load();
    expect(adapter).toHaveBeenCalledOnce();
    storeSession({ ...session, id: "next-session-marker" });
    finish();

    await expect(result).rejects.toMatchObject({ code: "ERR_CANCELED" });
  });

  it("aborts a pending write when the tab ends its session", async () => {
    storeSession(session);
    setTabRequestSession(session);
    const { adapter, finish } = deferResponse();
    client.defaults.adapter = adapter;

    const result = write();
    expect(adapter).toHaveBeenCalledOnce();
    setTabRequestSession(null);
    expect(adapter.mock.calls[0][0].signal?.aborted).toBe(true);
    finish();

    await expect(result).rejects.toMatchObject({ code: "ERR_CANCELED" });
  });

  it("keeps successful results from the same session through token renewal", async () => {
    storeSession(session);
    setTabRequestSession(session);
    const { adapter, finish } = deferResponse();
    client.defaults.adapter = adapter;

    const result = load();
    const renewed = { ...session, token: "renewed-credential-marker" };
    storeSession(renewed);
    setTabRequestSession(renewed);
    finish();

    await expect(result).resolves.toEqual({});
    expect(adapter.mock.calls[0][0].signal?.aborted).toBe(false);
  });

  it("keeps a renewed token when an earlier request in the same session returns 401", async () => {
    storeSession(session);
    setTabRequestSession(session);
    const { adapter, finish } = deferResponse(401);
    client.defaults.adapter = adapter;

    const result = load();
    const renewed = { ...session, token: "renewed-credential-marker" };
    storeSession(renewed);
    setTabRequestSession(renewed);
    finish();

    await expect(result).rejects.toMatchObject({ response: { status: 401 } });
    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(JSON.stringify(renewed));
  });
});

it.each(["caller", "tab"] as const)(
  "propagates cancellation from the %s signal",
  async (source) => {
    const session = { role: "tutor", token: "credential-marker", id: "session-marker" } as const;
    storeSession(session);
    setTabRequestSession(session);
    const { adapter, finish } = deferResponse();
    const caller = new AbortController();

    const result = api.get("/test", { adapter, signal: caller.signal });
    expect(adapter).toHaveBeenCalledOnce();
    if (source === "caller") caller.abort();
    else setTabRequestSession(null);
    expect(adapter.mock.calls[0][0].signal?.aborted).toBe(true);
    finish();

    await expect(result).rejects.toMatchObject({ code: "ERR_CANCELED" });
  }
);

it("keeps the session captured before asynchronous request middleware", async () => {
  const session = { role: "tutor", token: "credential-marker", id: "session-marker" } as const;
  storeSession(session);
  setTabRequestSession(session);
  const { resumed, release } = pause();
  const interceptor = api.interceptors.request.use(async (config) => {
    await resumed;
    return config;
  });
  const adapter = vi.fn(respond);
  try {
    const result = api.get("/test", { adapter });
    const next = { ...session, id: "new-session-marker" };
    storeSession(next);
    setTabRequestSession(next);
    release();

    await expect(result).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(adapter).not.toHaveBeenCalled();
  } finally {
    api.interceptors.request.eject(interceptor);
  }
});

it("discards a 401 when the original session ends while expiration waits for the storage lock", async () => {
  const session = { role: "tutor", token: "credential-marker", id: "session-marker" } as const;
  storeSession(session);
  setTabRequestSession(session);
  const lockStarted = pause();
  const lockAvailable = pause();
  vi.stubGlobal("navigator", {
    locks: {
      request: async (_key: string, update: () => unknown) => {
        lockStarted.release();
        await lockAvailable.resumed;
        return update();
      },
    },
  });
  const { adapter, finish } = deferResponse(401);
  const result = api.get("/test", { adapter });
  finish();

  await lockStarted.resumed;
  const next = { ...session, id: "new-session-marker" };
  storeSession(next);
  setTabRequestSession(next);
  lockAvailable.release();

  await expect(result).rejects.toMatchObject({ code: "ERR_CANCELED" });
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(JSON.stringify(next));
});

it("releases the session signal listener when a request fails", async () => {
  const session: BrowserSession = {
    role: "tutor",
    token: "credential-marker",
    id: "session-marker",
  };
  storeSession(session);
  setTabRequestSession(session);
  const signal = getTabRequestSignal();
  const addListener = vi.spyOn(signal, "addEventListener");
  const removeListener = vi.spyOn(signal, "removeEventListener");
  const adapter = vi.fn<AxiosAdapter>(async (config) => {
    throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
  });

  await expect(api.get("/test", { adapter })).rejects.toMatchObject({
    code: AxiosError.ERR_NETWORK,
  });

  expect(adapter.mock.calls[0][0].signal).not.toBe(signal);
  expect(addListener).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function));
  expect(removeListener.mock.calls).toEqual(addListener.mock.calls);
});

it.each([
  { role: "tutor", client: api },
  { role: "student", client: studentApi },
] as const)(
  "clears the loaded $role session after a 401 while a public form is open",
  async ({ role, client }) => {
    const session: BrowserSession = { role, token: "credential-marker", id: "session-marker" };
    storeSession(session);
    const replace = vi.fn();
    vi.stubGlobal("location", { pathname: "/register", replace });
    const observed = vi.fn();
    onTestFinished(createWatch({ unit: browserSessionModel.$tabSession, fn: observed }));
    await browserSessionModel.restoreSessionFx({ role, activate: true });
    expect(observed).toHaveBeenLastCalledWith(session);

    const { adapter, finish } = deferResponse(401);
    const result = client.get("/test", { adapter });
    finish();

    await expect(result).rejects.toMatchObject({ response: { status: 401 } });
    expect(observed).toHaveBeenLastCalledWith(null);
    expect(replace).not.toHaveBeenCalled();
  }
);

it.each([
  { intent: "another tab", nextTab: "", redirects: [["/login"]] },
  { intent: "this tab", nextTab: "next-session-marker", redirects: [] },
])("handles a cleared session while signing in from $intent", async ({ nextTab, redirects }) => {
  const session: BrowserSession = {
    role: "tutor",
    token: "credential-marker",
    id: "session-marker",
  };
  const next: BrowserSession = { role: "student", token: "next-marker", id: "next-session-marker" };
  storeSession(session);
  setTabRequestSession(session);
  const replace = vi.fn();
  vi.stubGlobal("location", { pathname: "/dashboard", replace });
  vi.stubGlobal("navigator", {
    locks: {
      request: async (_key: string, update: () => unknown) => {
        const cleared = update();
        storeSession(next);
        if (nextTab) rememberTabSessionId(nextTab);
        return cleared;
      },
    },
  });
  const { adapter, finish } = deferResponse(401);
  const result = api.get("/test", { adapter });
  finish();

  await expect(result).rejects.toMatchObject({ code: "ERR_CANCELED" });
  expect(replace.mock.calls).toEqual(redirects);
  expect(readTabSessionId()).toBe(nextTab);
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(JSON.stringify(next));
});

it.each([
  {
    send: () => authApi.verifyEmail({ email: "test@example.test", code: "123456" }),
    path: "/auth/verify-email",
  },
  {
    send: () => studentAuthApi.login({ email: "test@example.test", password: "pass-marker" }),
    path: "/student-auth/login",
  },
  { send: notificationsApi.getVapidKey, path: "/push/vapid-key" },
])("sends public $path without the browser session credential", async ({ send, path }) => {
  const session = { role: "tutor", token: "credential-marker", id: "session-marker" } as const;
  storeSession(session);
  setTabRequestSession(session);
  const adapter = vi.fn(respond);
  publicApi.defaults.adapter = adapter;

  await send();

  expect(adapter.mock.calls[0][0].url).toBe(path);
  expect(adapter.mock.calls[0][0].headers.has("Authorization")).toBe(false);
});

it("keeps the active session when a previous student sign-out returns 401", async () => {
  const session = { role: "student", token: "current-marker", id: "session-marker" } as const;
  storeSession(session);
  setTabRequestSession(session);
  const { adapter, finish } = deferResponse(401);
  publicApi.defaults.adapter = adapter;

  const result = studentAuthApi.logout("signed-out-marker");
  const [config] = adapter.mock.calls[0];
  expect(config.url).toBe("/student-auth/logout");
  expect(config.headers.get("Authorization")).toBe("Bearer signed-out-marker");
  finish();

  await expect(result).rejects.toMatchObject({ response: { status: 401 } });
  expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(JSON.stringify(session));
});
