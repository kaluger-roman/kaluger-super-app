import { Socket } from "node:net";

import axios from "axios";
import { http, HttpResponse } from "msw";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { server, takeUnhandledRequest, takeUnhandledRequests } from "./mocks/server";

const importTimeRequestUrl = "http://localhost:3001/api/network-guard/import-time";
const importTimeRequestEntry = `GET ${importTimeRequestUrl}`;

// Start before Vitest runs hooks. Block real sockets, including a possible CORS preflight.
const importTimeRequest = (async () => {
  const socketConnect = vi.spyOn(Socket.prototype, "connect").mockImplementation(() => {
    throw new Error("Unexpected socket connection from the import-time XHR");
  });

  try {
    const [response] = await Promise.allSettled([
      axios.get(importTimeRequestUrl, { adapter: "xhr" }),
    ]);

    return {
      response,
      connectionAttempts: socketConnect.mock.calls.length,
      unhandledRequest: takeUnhandledRequest(importTimeRequestEntry),
    };
  } finally {
    socketConnect.mockRestore();
  }
})();

describe("network guard", () => {
  beforeAll(async () => {
    await importTimeRequest;
  });

  it("should intercept an axios XHR started while the test module loads", async () => {
    const { response, connectionAttempts, unhandledRequest } = await importTimeRequest;

    expect(connectionAttempts).toBe(0);
    expect(response).toMatchObject({ status: "rejected", reason: { message: "Network Error" } });
    expect(unhandledRequest).toBe(importTimeRequestEntry);
  });

  it("should answer an unhandled axios request with a network error and record it", async () => {
    await expect(axios.get("http://localhost:3001/api/lessons")).rejects.toThrow("Network Error");

    // Taken here so that setup.ts does not fail this test for it.
    expect(takeUnhandledRequests()).toEqual(["GET http://localhost:3001/api/lessons"]);
  });

  it("should record an unhandled fetch request", async () => {
    await expect(
      fetch("http://localhost:3001/api/students/1/archive", { method: "PUT" })
    ).rejects.toThrow();

    expect(takeUnhandledRequests()).toEqual(["PUT http://localhost:3001/api/students/1/archive"]);
  });

  it("should let a test handler answer the request", async () => {
    server.use(http.get("*/api/news/has-unread", () => HttpResponse.json({ hasUnread: true })));

    const response = await axios.get("http://localhost:3001/api/news/has-unread");

    expect(response.data).toEqual({ hasUnread: true });
    expect(takeUnhandledRequests()).toEqual([]);
  });

  it("should drop the test handlers after each test", async () => {
    await expect(axios.get("http://localhost:3001/api/news/has-unread")).rejects.toThrow();

    expect(takeUnhandledRequests()).toEqual(["GET http://localhost:3001/api/news/has-unread"]);
  });
});
