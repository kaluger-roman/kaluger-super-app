import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "../../../__tests__/mocks/server";
import { adminApi, adminApiMethods } from "../admin";
import { ADMIN_OVERVIEW_TIMEOUT_MS, ADMIN_TOKEN_KEY } from "../admin.constants";

describe("admin overview requests", () => {
  it("bounds its wait time so a stalled request can be retried", async () => {
    const get = vi.spyOn(adminApi, "get").mockRejectedValue(new Error("offline"));
    try {
      await expect(adminApiMethods.getOverview()).rejects.toThrow("offline");
      expect(get).toHaveBeenCalledWith("/admin/overview", { timeout: ADMIN_OVERVIEW_TIMEOUT_MS });
    } finally {
      get.mockRestore();
    }
  });

  it("keeps a new admin token when an old overview request returns 401", async () => {
    let reportStarted: () => void = () => undefined;
    let completeRequest: () => void = () => undefined;
    let authorization: string | null = null;
    const requestStarted = new Promise<void>((resolve) => {
      reportStarted = resolve;
    });
    const responsePending = new Promise<void>((resolve) => {
      completeRequest = resolve;
    });
    server.use(
      http.get("*/api/admin/overview", async ({ request }) => {
        authorization = request.headers.get("Authorization");
        reportStarted();
        await responsePending;
        return new HttpResponse(null, { status: 401 });
      })
    );

    localStorage.setItem(ADMIN_TOKEN_KEY, "old-token");
    const oldRequest = adminApiMethods.getOverview();
    await requestStarted;
    localStorage.setItem(ADMIN_TOKEN_KEY, "new-token");
    completeRequest();

    await expect(oldRequest).rejects.toMatchObject({ response: { status: 401 } });
    expect(authorization).toBe("Bearer old-token");
    expect(localStorage.getItem(ADMIN_TOKEN_KEY)).toBe("new-token");
  });

  it("invalidates the active token if its overview request returns 403", async () => {
    localStorage.setItem(ADMIN_TOKEN_KEY, "active-token");
    server.use(http.get("*/api/admin/overview", () => new HttpResponse(null, { status: 403 })));

    await expect(adminApiMethods.getOverview()).rejects.toMatchObject({
      response: { status: 403 },
    });
    expect(localStorage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
  });
});
