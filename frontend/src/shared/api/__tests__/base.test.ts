import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "../../../__tests__/mocks/server";
import { getStudentToken, getTutorToken, readTabSessionId } from "../../auth";
import { setTabRequestSession } from "../../auth/testSeams.helpers";
import { authApi } from "../auth";
import { api } from "../base";
import { notificationsApi } from "../notifications";
import { studentApi } from "../studentBase";

const TOKEN_KEY = "authToken";
const TEST_URL = "*/api/test";

// The tests go through the app's own instance and answer it over MSW: its adapter, the modules
// and window.localStorage stay as they are for the next file of the shared project.
const answerWith = (status: number, body: Record<string, unknown>) =>
  server.use(http.get(TEST_URL, () => HttpResponse.json(body, { status })));

const recordAuthorization = () => {
  const seen: (string | null)[] = [];
  server.use(
    http.get(TEST_URL, ({ request }) => {
      seen.push(request.headers.get("Authorization"));
      return HttpResponse.json({});
    })
  );
  return seen;
};

// A 401 sends the tab to the login page through window.location.
const openPage = (pathname: string) => {
  const page = { pathname, href: `http://localhost:3000${pathname}` };
  vi.stubGlobal("location", {
    ...page,
    replace: (target: string) => {
      page.href = target;
    },
  });
  return page;
};

const requestTest = () => api.get("/test").catch((error: unknown) => error);

const storeSession = (role: "tutor" | "student", token: string, id = token) => {
  const session = { role, token, id };
  localStorage.setItem("appSession", JSON.stringify(session));
  return session;
};

const acceptLegacyTutorSession = (token: string) => {
  localStorage.setItem(TOKEN_KEY, token);
  setTabRequestSession({ role: "tutor", token, id: null });
};

describe("api axios instance", () => {
  it("should create axios instance with correct baseURL", () => {
    expect(api.defaults.baseURL).toBe("http://localhost:3001/api");
  });

  it("should create axios instance with Content-Type header", () => {
    expect(api.defaults.headers["Content-Type"]).toBe("application/json");
  });

  describe("request interceptor", () => {
    it("should add Authorization header when token is present", async () => {
      acceptLegacyTutorSession("test-token-123");
      const seen = recordAuthorization();

      await api.get("/test");

      expect(seen).toEqual(["Bearer test-token-123"]);
    });

    it("should not add Authorization header when token is absent", async () => {
      const seen = recordAuthorization();

      await api.get("/test");

      expect(seen).toEqual([null]);
    });
  });

  describe("response interceptor", () => {
    it("should pass through successful response", async () => {
      answerWith(200, { message: "success" });

      const response = await api.get("/test");

      expect(response.data.message).toBe("success");
    });

    it("should remove authToken from localStorage on 401 error", async () => {
      acceptLegacyTutorSession("test-token");
      openPage("/students");
      answerWith(401, { message: "Unauthorized" });

      await requestTest();

      expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
      expect(readTabSessionId()).toBe("");
    });

    it("keeps the active session when credentials are rejected in another tab", async () => {
      storeSession("tutor", "current-token");
      const page = openPage("/login");
      const authorization = vi.fn();
      server.use(
        http.post("*/api/auth/login", ({ request }) => {
          authorization(request.headers.get("Authorization"));
          return HttpResponse.json({ error: "Неверный email или пароль" }, { status: 401 });
        })
      );

      await expect(
        authApi.login({ email: "different@example.com", password: "wrong" })
      ).rejects.toMatchObject({ response: { status: 401 } });

      expect(authorization).toHaveBeenCalledExactlyOnceWith(null);
      expect(getTutorToken()).toBe("current-token");
      expect(page.href).toBe("http://localhost:3000/login");
    });

    it("keeps the current token when an older request returns 401", async () => {
      const page = openPage("/students");
      acceptLegacyTutorSession("old-token");
      let finishResponse: () => void = () => undefined;
      const pendingResponse = new Promise<void>((resolve) => {
        finishResponse = resolve;
      });
      const observed = vi.fn();
      server.use(
        http.get(TEST_URL, async ({ request }) => {
          observed(request.headers.get("Authorization"));
          await pendingResponse;
          return HttpResponse.json({ message: "Unauthorized" }, { status: 401 });
        })
      );
      const pending = requestTest();
      await vi.waitFor(() => expect(observed).toHaveBeenCalledWith("Bearer old-token"));

      localStorage.setItem(TOKEN_KEY, "new-token");
      finishResponse();

      expect(await pending).toMatchObject({ code: "ERR_CANCELED" });
      expect(localStorage.getItem(TOKEN_KEY)).toBe("new-token");
      expect(page.href).toBe("http://localhost:3000/students");
    });

    it.each([false, true])(
      "returns a background push 401 without clearing the current session (renewed = %s)",
      async (renewed) => {
        const page = openPage("/students");
        const token = "current-token";
        const session = storeSession("tutor", token);
        setTabRequestSession(session);
        const authorization = vi.fn();
        let reply: () => void = () => undefined;
        const pending = new Promise<void>((resolve) => {
          reply = resolve;
        });
        server.use(
          http.post("*/api/push/subscribe", async ({ request }) => {
            authorization(request.headers.get("Authorization"));
            await pending;
            return HttpResponse.json({ message: "Unauthorized" }, { status: 401 });
          })
        );

        const subscription = notificationsApi.subscribe(
          {
            subscription: {
              endpoint: "https://push.example.com/device",
              keys: { p256dh: "p", auth: "a" },
            },
          },
          { signal: new AbortController().signal, token }
        );

        await vi.waitFor(() =>
          expect(authorization).toHaveBeenCalledExactlyOnceWith(`Bearer ${token}`)
        );
        if (renewed) setTabRequestSession(storeSession("tutor", "renewed-token", session.id));
        reply();
        await expect(subscription).rejects.toMatchObject({ response: { status: 401 } });

        expect(getTutorToken()).toBe(renewed ? "renewed-token" : token);
        expect(page.href).toBe("http://localhost:3000/students");
      }
    );

    it("should redirect to /login on 401 error when not on login page", async () => {
      const page = openPage("/students");
      answerWith(401, { message: "Unauthorized" });

      await requestTest();

      expect(page.href).toBe("/login");
    });

    it.each(["/login", "/register", "/admin"])(
      "should not redirect to /login on 401 error when already on %s",
      async (pathname) => {
        const page = openPage(pathname);
        answerWith(401, { message: "Unauthorized" });

        await requestTest();

        expect(page.href).toBe(`http://localhost:3000${pathname}`);
      }
    );

    it("should reject promise with error on 401", async () => {
      openPage("/students");
      answerWith(401, { message: "Unauthorized" });

      await expect(api.get("/test")).rejects.toMatchObject({
        response: { status: 401, data: { message: "Unauthorized" } },
      });
    });

    it("should reject promise with error on non-401 errors", async () => {
      answerWith(500, { message: "Internal Server Error" });

      await expect(api.get("/test")).rejects.toMatchObject({
        response: { status: 500, data: { message: "Internal Server Error" } },
      });
    });

    it("should not remove token on non-401 errors", async () => {
      acceptLegacyTutorSession("test-token");
      answerWith(500, { message: "Internal Server Error" });

      await requestTest();

      expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token");
    });

    it("should not redirect on non-401 errors", async () => {
      const page = openPage("/students");
      answerWith(404, { message: "Not Found" });

      await requestTest();

      expect(page.href).toBe("http://localhost:3000/students");
    });

    it("should handle errors without response object", async () => {
      acceptLegacyTutorSession("test-token");
      server.use(http.get(TEST_URL, () => HttpResponse.error()));

      await expect(api.get("/test")).rejects.toMatchObject({ message: "Network Error" });
      expect(localStorage.getItem(TOKEN_KEY)).toBe("test-token");
    });
  });
});

describe.each([
  { role: "tutor", client: api },
  { role: "student", client: studentApi },
] as const)("late 401 after switching from a $role session", ({ role, client }) => {
  it("keeps the active role and does not redirect", async () => {
    setTabRequestSession(storeSession(role, "previous-token"));
    const page = openPage("/dashboard");
    const authorization = vi.fn();
    let reply: () => void = () => undefined;
    const pendingResponse = new Promise<void>((resolve) => {
      reply = resolve;
    });
    server.use(
      http.get(TEST_URL, async ({ request }) => {
        authorization(request.headers.get("Authorization"));
        await pendingResponse;
        return HttpResponse.json({ message: "Unauthorized" }, { status: 401 });
      })
    );

    const pending = client.get("/test").catch((error: unknown) => error);
    await vi.waitFor(() => expect(authorization).toHaveBeenCalledWith("Bearer previous-token"));
    const nextRole = role === "tutor" ? "student" : "tutor";
    storeSession(nextRole, "current-token");
    reply();

    expect(await pending).toMatchObject({ code: "ERR_CANCELED" });
    expect(getTutorToken()).toBe(nextRole === "tutor" ? "current-token" : null);
    expect(getStudentToken()).toBe(nextRole === "student" ? "current-token" : null);
    expect(page.href).toBe("http://localhost:3000/dashboard");
  });
});
