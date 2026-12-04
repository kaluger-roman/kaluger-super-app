import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildSocketUrl,
  canReconnectSocket,
  planStaleSocketReconnect,
  isTakenElsewhere,
  parseSocketMessage,
  toControlMessage,
  toSocketClose,
} from "../socketConnection.helpers";

const TAB_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const REVOKED = new Set([1008, 4001]);
const closeWith = (code: number) => ({ ws: {} as WebSocket, code, token: "t-1" });

describe("app/model/socketConnection.helpers buildSocketUrl", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("should send the token, a stable tab id and resume only when asked", () => {
    const first = new URL(buildSocketUrl("/ws", "a b", true));
    const second = new URL(buildSocketUrl("/ws", "a b", false));

    expect(first.pathname).toBe("/ws");
    expect(first.searchParams.get("token")).toBe("a b");
    expect(first.searchParams.get("resume")).toBe("1");
    expect(second.searchParams.get("resume")).toBeNull();
    expect(first.searchParams.get("tab")).toMatch(TAB_ID_PATTERN);
    expect(second.searchParams.get("tab")).toBe(first.searchParams.get("tab"));
  });

  it("should build a valid tab id without crypto.randomUUID (plain http on a LAN)", async () => {
    vi.stubGlobal("crypto", {});
    const helpers = await import("../socketConnection.helpers");

    const url = new URL(helpers.buildSocketUrl("/ws", "t", false));

    expect(url.searchParams.get("tab")).toMatch(TAB_ID_PATTERN);
  });
});

describe("app/model/socketConnection.helpers parseSocketMessage", () => {
  it("should parse JSON and log and drop anything else", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(parseSocketMessage('{"type":"x"}', "WS")).toEqual({ type: "x" });
    expect(parseSocketMessage("not json", "WS")).toBeUndefined();
    expect(parseSocketMessage(new ArrayBuffer(1), "WS")).toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});

describe("app/model/socketConnection.helpers toControlMessage", () => {
  it("should recognize the connection control messages only", () => {
    expect(toControlMessage({ type: "connection_ready" })).toBe("ready");
    expect(toControlMessage({ type: "connection_waiting", reason: "call" })).toBe("waiting");
    expect(toControlMessage({ type: "lesson_deleted" })).toBeNull();
    expect(toControlMessage(null)).toBeNull();
    expect(toControlMessage(1)).toBeNull();
    expect(toControlMessage("connection_ready")).toBeNull();
  });
});

describe("app/model/socketConnection.helpers isTakenElsewhere", () => {
  it("should see the connection taken elsewhere only on the held-elsewhere close", () => {
    expect(isTakenElsewhere(closeWith(4000))).toBe(true);
    expect(isTakenElsewhere(closeWith(1006))).toBe(false);
    expect(isTakenElsewhere(closeWith(4004))).toBe(false);
  });
});

describe("app/model/socketConnection.helpers toSocketClose", () => {
  it("should map close codes to what the tab does next", () => {
    expect(toSocketClose(closeWith(4000), REVOKED, null)).toEqual({
      revokedToken: null,
      elsewhere: "tab",
      callEnded: false,
      holderGone: false,
    });
    expect(toSocketClose(closeWith(4003), REVOKED, null)).toEqual({
      revokedToken: null,
      elsewhere: null,
      callEnded: true,
      holderGone: false,
    });
    expect(toSocketClose(closeWith(4004), REVOKED, null)).toEqual({
      revokedToken: null,
      elsewhere: null,
      callEnded: true,
      holderGone: true,
    });
    expect(toSocketClose(closeWith(4004), REVOKED, "call")).toEqual({
      revokedToken: null,
      elsewhere: "call",
      callEnded: true,
      holderGone: true,
    });
    expect(toSocketClose(closeWith(4001), REVOKED, null).revokedToken).toBe("t-1");
    expect(toSocketClose(closeWith(4001), new Set(), null).revokedToken).toBeNull();
    expect(toSocketClose(closeWith(1006), REVOKED, null)).toEqual({
      revokedToken: null,
      elsewhere: null,
      callEnded: false,
      holderGone: false,
    });
  });

  it("should keep a tab that waited for a call out of the reconnect race", () => {
    expect(toSocketClose(closeWith(1006), REVOKED, "call").elsewhere).toBe("tab");
    expect(toSocketClose(closeWith(4003), REVOKED, "call")).toEqual({
      revokedToken: null,
      elsewhere: "call",
      callEnded: true,
      holderGone: false,
    });
    expect(toSocketClose(closeWith(4000), REVOKED, "call").elsewhere).toBe("tab");
    expect(toSocketClose(closeWith(4001), REVOKED, "call")).toEqual({
      revokedToken: "t-1",
      elsewhere: null,
      callEnded: false,
      holderGone: false,
    });
  });
});

describe("app/model/socketConnection.helpers notification reconnect", () => {
  it("should allow only an explicit open for an empty connection held by another tab", () => {
    const request = {
      enabled: true,
      connection: null,
      elsewhere: "tab" as const,
      notificationHandshake: false,
    };
    expect(canReconnectSocket(request, false)).toBe(true);
    expect(canReconnectSocket(request, true)).toBe(false);
    expect(canReconnectSocket({ ...request, elsewhere: "call" }, false)).toBe(false);
    expect(canReconnectSocket({ ...request, notificationHandshake: true }, false)).toBe(false);
  });

  it("should allow an explicit timeout retry only for the identified recipient", () => {
    const state = {
      pending: "c-1",
      recipient: null,
      notificationRoles: ["tutor" as const, "student" as const],
      ambiguous: false,
      reconnects: {},
      connected: true,
      callRole: null,
    };
    expect(planStaleSocketReconnect(state, "student").resume).toBe(true);
    expect(planStaleSocketReconnect({ ...state, recipient: "student" }, "student").resume).toBe(
      false
    );
    expect(
      planStaleSocketReconnect({ ...state, notificationRoles: ["student"] }, "student").resume
    ).toBe(false);
  });
});
