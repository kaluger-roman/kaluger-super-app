import { createEvent, createWatch, fork, sample, scopeBind } from "effector";
import type { Store } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callModel, callNotificationOpenModel, callResumeModel } from "@features/videoCall";
import {
  resetCallTransportsForTests,
  setWebRtcAdapter,
  stopAllSessions,
} from "@features/videoCall/testSeams.helpers";
import { browserSessionModel } from "@shared";

import * as appInitModel from "../appInit.model";
import "../sessionLogout.model";
import * as studentWebSocketModel from "../studentWebSocket.model";
import { WS_NOTIFICATION_READY_TIMEOUT_MS } from "../webSocket.constants";
import * as webSocketModel from "../webSocket.model";

// The real tutor session expiry sends the window to /login, which would outlive the test.
vi.mock("@shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared")>();
  const hasMigratedSession = () => localStorage.getItem("appSession") !== null;
  return {
    ...actual,
    expireTutorSession: vi.fn(),
    // These transport tests also cover legacy call states with two independent sockets.
    browserSessionModel: {
      ...actual.browserSessionModel,
      getTabSessionToken: (role: "tutor" | "student") =>
        hasMigratedSession()
          ? actual.browserSessionModel.getTabSessionToken(role)
          : localStorage.getItem(role === "tutor" ? "authToken" : "studentToken"),
    },
    getTutorToken: () =>
      hasMigratedSession() ? actual.getTutorToken() : localStorage.getItem("authToken"),
    getStudentToken: () =>
      hasMigratedSession() ? actual.getStudentToken() : localStorage.getItem("studentToken"),
  };
});

let sockets: MockWebSocket[] = [];

const readStore = <T>(store: Store<T>): T => {
  const probe = createEvent();
  const values: T[] = [];
  const unwatch = createWatch({
    unit: sample({ clock: probe, source: store }),
    fn: (value) => values.push(value),
  });
  probe();
  unwatch();
  return values[0];
};

class MockWebSocket {
  url: string;
  send = vi.fn();
  close = vi.fn();
  onopen: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  readyState = 1;

  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
}

const idleAdapter = {
  createPeerConnection: vi.fn(),
  getUserMedia: vi.fn(),
  getDisplayMedia: vi.fn(),
  createMediaStream: vi.fn(),
  supportsDisplayMedia: vi.fn(() => true),
};

const CONNECTION_READY = JSON.stringify({ type: "connection_ready" });
const CONNECTION_WAITING = JSON.stringify({ type: "connection_waiting", reason: "call" });

const incoming = (callId: string) =>
  JSON.stringify({ type: "call_incoming", callId, callerName: "Анна", iceServers: [] });

const callState = (callId: string | null) =>
  JSON.stringify({
    type: "call_state",
    call: callId && {
      callId,
      status: "ringing",
      direction: "incoming",
      peerName: "Анна",
      lesson: null,
      iceServers: [],
      peerPresence: { presence: "on_screen", audioSuspended: false, videoSuspended: false },
      connectedAt: null,
    },
  });

// Longer than the wait for call_state that tells a dead socket.
const PAST_REPLY_TIMEOUT_MS = 4_000;

const callConnections = [
  {
    role: "tutor",
    tokenKey: "authToken",
    connect: webSocketModel.connectWebSocket,
    disconnect: webSocketModel.disconnectWebSocket,
    elsewhere: webSocketModel.$elsewhere,
  },
  {
    role: "student",
    tokenKey: "studentToken",
    connect: studentWebSocketModel.connectStudentWebSocket,
    disconnect: studentWebSocketModel.disconnectStudentWebSocket,
    elsewhere: studentWebSocketModel.$elsewhere,
  },
] as const;

describe.each(callConnections)(
  "app/model $role socket call wiring",
  ({ role, tokenKey, connect, disconnect, elsewhere }) => {
    beforeEach(() => {
      sockets = [];
      localStorage.setItem(tokenKey, "test-token");
      vi.stubGlobal("WebSocket", MockWebSocket);
      setWebRtcAdapter(idleAdapter);
    });

    afterEach(() => {
      callModel.hangUp();
      disconnect();
      sockets.forEach((socket) => socket.onclose?.({ code: 1000 }));
      stopAllSessions();
      resetCallTransportsForTests();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      localStorage.removeItem(tokenKey);
    });

    const openSocket = (connectSocket = connect): MockWebSocket => {
      connectSocket();
      const socket = sockets[sockets.length - 1];
      socket.onopen?.();
      socket.onmessage?.({ data: CONNECTION_READY });
      return socket;
    };

    const watchPhases = () => {
      const phases: string[] = [];
      const unwatch = createWatch({
        unit: callModel.$callPhase,
        fn: (phase) => phases.push(phase),
      });
      return { phases, unwatch };
    };

    it("should route call signals from the socket into the call model", () => {
      const socket = openSocket();
      const { phases, unwatch } = watchPhases();

      socket.onmessage?.({ data: incoming("c-1") });
      unwatch();

      expect(phases).toContain("incoming");
    });

    it("should drop a malformed call signal", () => {
      const socket = openSocket();
      const { phases, unwatch } = watchPhases();

      socket.onmessage?.({ data: JSON.stringify({ type: "call_incoming", callId: "c-x" }) });
      unwatch();

      expect(phases).not.toContain("incoming");
    });

    it("should send call answers back through the same socket", () => {
      const socket = openSocket();
      socket.onmessage?.({ data: incoming("c-2") });

      callModel.rejectCall();

      expect(socket.send).toHaveBeenCalledWith(
        JSON.stringify({ type: "call_reject", callId: "c-2" })
      );
    });

    it("should not send call signals over a socket the server has not registered yet", () => {
      connect();
      const socket = sockets[sockets.length - 1];
      socket.onopen?.();
      socket.onmessage?.({ data: incoming("c-unready") });

      callModel.rejectCall();

      expect(socket.send).not.toHaveBeenCalled();
    });

    it("should keep the call when the socket closes (039: the server holds it)", () => {
      const socket = openSocket();
      socket.onmessage?.({ data: incoming("c-3") });
      const { phases, unwatch } = watchPhases();

      socket.onclose?.({ code: 1006 });
      unwatch();

      expect(phases).not.toContain("idle");
      expect(readStore(callModel.$callId)).toBe("c-3");
      expect(readStore(callResumeModel.$isOwnTransportLost)).toBe(true);
    });

    it("should drop a ringing call without signals when a page opened from its notification takes the connection (regression: incoming screen kept for 190 s)", () => {
      const socket = openSocket();
      socket.onmessage?.({ data: incoming("c-6") });
      socket.send.mockClear();

      socket.onclose?.({ code: 4000 });

      expect(readStore(callModel.$callPhase)).toBe("idle");
      expect(readStore(callResumeModel.$isOwnTransportLost)).toBe(false);
      expect(socket.send).not.toHaveBeenCalled();
    });

    it("should drop a ringing call when the reconnect is refused because another page holds the connection", () => {
      const socket = openSocket();
      socket.onmessage?.({ data: incoming("c-7") });
      socket.onclose?.({ code: 1006 });
      appInitModel.onlineStatusChanged(true);
      const next = sockets[sockets.length - 1];

      next.onclose?.({ code: 4000 });

      expect(readStore(callModel.$callPhase)).toBe("idle");
      expect(readStore(callResumeModel.$isOwnTransportLost)).toBe(false);
      expect(next.send).not.toHaveBeenCalled();
    });

    it("should connect without resume when the incoming call notification is tapped in a running app", () => {
      const socket = openSocket();
      socket.onclose?.({ code: 4000 });

      appInitModel.serviceWorkerMessaged({ type: "call_notification_opened", callId: "c-8" });

      const next = sockets[sockets.length - 1];
      expect(next).not.toBe(socket);
      expect(new URL(next.url).searchParams.get("resume")).toBeNull();
      next.onopen?.();
      next.onmessage?.({ data: CONNECTION_READY });
      next.onmessage?.({ data: callState("c-8") });
      expect(readStore(callModel.$callPhase)).toBe("incoming");
    });

    it("should reopen a sleeping socket without resume when the call of a tapped notification does not come (regression: «Использовать здесь» instead of the incoming call)", async () => {
      vi.useFakeTimers();
      const socket = openSocket();

      appInitModel.serviceWorkerMessaged({ type: "call_notification_opened", callId: "c-9" });
      expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: "call_sync" }));
      expect(sockets[sockets.length - 1]).toBe(socket);
      await vi.advanceTimersByTimeAsync(PAST_REPLY_TIMEOUT_MS);

      const next = sockets[sockets.length - 1];
      expect(next).not.toBe(socket);
      expect(socket.close).toHaveBeenCalled();
      expect(new URL(next.url).searchParams.get("resume")).toBeNull();
      next.onopen?.();
      next.onmessage?.({ data: CONNECTION_READY });
      expect(next.send).toHaveBeenCalledWith(JSON.stringify({ type: "call_sync" }));
      next.onmessage?.({ data: callState("c-9") });
      expect(readStore(callModel.$callPhase)).toBe("incoming");
      vi.useRealTimers();
    });

    const tabSession = { role, token: "test-token", id: "session" };
    const testSession = () => {
      const scope = fork({ values: [[browserSessionModel.$tabSession, tabSession]] });
      const run = scopeBind(<Result>(action: () => Result) => action(), { scope });
      const other = role === "tutor" ? callConnections[1] : callConnections[0];
      const incomingUrl = role === "student" ? "/student/cabinet/schedule" : "/dashboard";
      const stale = vi.fn();
      const unwatch = createWatch({
        unit: callNotificationOpenModel.staleCallNotificationOpened,
        fn: stale,
        scope,
      });
      const open = () => run(openSocket);
      const openOther = () => {
        localStorage.setItem(other.tokenKey, "other-test-token");
        return run(() => openSocket(other.connect));
      };
      const close = (socket: MockWebSocket, code: number) => run(() => socket.onclose?.({ code }));
      const receive = (socket: MockWebSocket, data: string) =>
        run(() => socket.onmessage?.({ data }));
      const tap = (callId: string, url: string | null = incomingUrl) =>
        run(() =>
          appInitModel.serviceWorkerMessaged({ type: "call_notification_opened", callId, url })
        );
      const cleanup = () => {
        unwatch();
        run(() => {
          callModel.hangUp();
          disconnect();
          other.disconnect();
        });
        localStorage.removeItem(other.tokenKey);
        vi.useRealTimers();
      };
      return { scope, run, stale, open, openOther, close, receive, tap, cleanup };
    };

    it.each([
      { scenario: "one role", bothRoles: false, legacy: false },
      { scenario: "both roles with a recipient", bothRoles: true, legacy: false },
      { scenario: "one role with an older notification", bothRoles: false, legacy: true },
    ])(
      "should recover the call when the old socket reports 4000 after the notification tap ($scenario)",
      async ({ bothRoles, legacy }) => {
        vi.useFakeTimers();
        const session = testSession();
        try {
          const oldSocket = session.open();
          const otherSocket = bothRoles ? session.openOther() : null;
          const previousCount = sockets.length;
          oldSocket.send.mockClear();
          otherSocket?.send.mockClear();

          session.tap("c-10", legacy ? null : undefined);
          const sync = JSON.stringify({ type: "call_sync" });
          expect(oldSocket.send).toHaveBeenCalledWith(sync);
          expect(otherSocket?.send.mock.calls ?? []).toEqual([]);
          expect(sockets).toHaveLength(previousCount);
          session.close(oldSocket, 4000);
          expect(sockets).toHaveLength(previousCount + 1);
          session.run(() => otherSocket?.onmessage?.({ data: callState(null) }));
          expect(session.stale).not.toHaveBeenCalled();

          expect(sockets).toHaveLength(previousCount + 1);
          const next = sockets[previousCount];
          expect(new URL(next.url).searchParams.get("resume")).toBeNull();
          session.receive(next, CONNECTION_READY);
          expect(next.send).toHaveBeenCalledWith(JSON.stringify({ type: "call_sync" }));
          session.receive(next, callState("c-10"));
          expect(session.scope.getState(callModel.$callPhase)).toBe("incoming");
          await vi.advanceTimersByTimeAsync(PAST_REPLY_TIMEOUT_MS);
          expect(sockets).toHaveLength(previousCount + 1);
        } finally {
          session.cleanup();
        }
      }
    );

    it.each([
      { outcome: "4000 before registration", registered: false, waiting: false },
      { outcome: "4000 after registration", registered: true, waiting: false },
      { outcome: "an ongoing call elsewhere", registered: false, waiting: true },
    ])(
      "should attempt one explicit reconnect for the notification after $outcome",
      async ({ registered, waiting }) => {
        vi.useFakeTimers();
        const session = testSession();
        try {
          const oldSocket = session.open();
          const otherSocket = waiting ? session.openOther() : null;
          const socketCount = sockets.length + 1;
          session.tap("c-11");
          session.close(oldSocket, 4000);
          expect(sockets).toHaveLength(socketCount);
          const next = sockets[socketCount - 1];

          session.run(appInitModel.appResumed);
          session.run(connect);
          expect(sockets).toHaveLength(socketCount);
          await vi.advanceTimersByTimeAsync(WS_NOTIFICATION_READY_TIMEOUT_MS - 1);
          expect(session.scope.getState(callNotificationOpenModel.$pendingNotificationCallId)).toBe(
            "c-11"
          );

          if (registered) session.receive(next, CONNECTION_READY);
          if (waiting) session.receive(next, CONNECTION_WAITING);
          else session.close(next, 4000);
          session.run(() => otherSocket?.onmessage?.({ data: callState(null) }));

          await vi.advanceTimersByTimeAsync(PAST_REPLY_TIMEOUT_MS);
          expect(sockets).toHaveLength(socketCount);
          expect(session.scope.getState(callNotificationOpenModel.$pendingNotificationCallId)).toBe(
            waiting ? "c-11" : null
          );
          expect(session.scope.getState(elsewhere)).toBe(waiting ? "call" : "tab");
          expect(session.stale).not.toHaveBeenCalled();
        } finally {
          session.cleanup();
        }
      }
    );

    it("should preserve the notification handshake while resuming the app", () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const displaced = session.open();
        session.close(displaced, 4000);
        session.tap("c-before-tap");
        expect(sockets).toHaveLength(2);
        session.run(appInitModel.appResumed);
        expect(sockets).toHaveLength(2);

        const next = sockets[1];
        expect(new URL(next.url).searchParams.get("resume")).toBeNull();
        session.receive(next, CONNECTION_READY);
        session.receive(next, callState("c-before-tap"));
        expect(session.scope.getState(callModel.$callPhase)).toBe("incoming");
      } finally {
        session.cleanup();
      }
    });

    it("should use ordinary resume when credentials change during the notification handshake", async () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-new-credentials");
        session.close(oldSocket, 4000);
        expect(sockets).toHaveLength(2);
        localStorage.setItem(tokenKey, "new-test-token");
        localStorage.setItem(
          "appSession",
          JSON.stringify({ ...tabSession, token: "new-test-token" })
        );
        session.run(browserSessionModel.sessionStorageChanged);
        await vi.advanceTimersByTimeAsync(0);
        expect(sockets).toHaveLength(3);
        const params = new URL(sockets[2].url).searchParams;
        expect(params.get("resume")).toBe("1");
        expect(params.get("token")).toBe("new-test-token");
        expect(
          session.scope.getState(callNotificationOpenModel.$pendingNotificationCallId)
        ).toBeNull();
      } finally {
        session.cleanup();
      }
    });

    it("should not repeat the explicit open with a token different from the one on the displaced socket", () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-token-before-close");
        localStorage.setItem(tokenKey, "new-test-token");
        session.close(oldSocket, 4000);
        expect(sockets).toHaveLength(1);
      } finally {
        session.cleanup();
      }
    });

    it("should keep the notification tied to the original token across an ordinary resume", () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-original-token");
        session.close(oldSocket, 1006);
        localStorage.setItem(tokenKey, "new-test-token");
        session.run(() => appInitModel.onlineStatusChanged(true));
        const resumed = sockets[1];
        expect(new URL(resumed.url).searchParams.get("token")).toBe("new-test-token");
        session.close(resumed, 4000);
        expect(sockets).toHaveLength(2);
      } finally {
        session.cleanup();
      }
    });

    it("should let the released connection confirm that the notified call has ended", () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-held-then-ended");
        session.close(oldSocket, 4000);
        session.receive(sockets[1], CONNECTION_WAITING);
        expect(session.stale).not.toHaveBeenCalled();

        session.close(sockets[1], 4003);
        expect(new URL(sockets[2].url).searchParams.get("resume")).toBe("1");
        session.receive(sockets[2], CONNECTION_READY);
        session.receive(sockets[2], callState(null));
        expect(session.stale).toHaveBeenCalledTimes(1);
      } finally {
        session.cleanup();
      }
    });

    it("should preserve the reply deadline of another role when a socket registers", async () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        const silentSocket = session.openOther();
        session.tap("c-other-silent", null);
        session.close(oldSocket, 1006);
        session.run(() => appInitModel.onlineStatusChanged(true));
        const replacement = sockets[2];
        session.receive(replacement, CONNECTION_READY);
        session.receive(replacement, callState(null));

        await vi.advanceTimersByTimeAsync(PAST_REPLY_TIMEOUT_MS);
        expect(sockets).toHaveLength(4);
        expect(silentSocket.close).toHaveBeenCalled();
        const next = sockets[3];
        expect(new URL(next.url).searchParams.get("resume")).toBe("1");
        session.receive(next, CONNECTION_READY);
        session.receive(next, callState("c-other-silent"));
        expect(session.scope.getState(callModel.$callPhase)).toBe("incoming");
      } finally {
        session.cleanup();
      }
    });

    it("should defer the stale notice until the ordinary reconnect succeeds after a transient disconnect", () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-transient");
        session.close(oldSocket, 4000);
        session.close(sockets[1], 1006);
        expect(session.scope.getState(callNotificationOpenModel.$pendingNotificationCallId)).toBe(
          "c-transient"
        );
        session.run(() => appInitModel.onlineStatusChanged(true));
        const automatic = sockets[2];
        expect(new URL(automatic.url).searchParams.get("resume")).toBe("1");
        session.receive(automatic, CONNECTION_READY);
        session.receive(automatic, callState(null));
        expect(session.stale).toHaveBeenCalledTimes(1);
      } finally {
        session.cleanup();
      }
    });

    it("should allow manual connection if the server never confirms the notification socket", async () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-stalled-handshake");
        session.close(oldSocket, 4000);
        session.run(connect);
        expect(sockets).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(WS_NOTIFICATION_READY_TIMEOUT_MS);
        expect(sockets).toHaveLength(3);
        expect(new URL(sockets[2].url).searchParams.get("resume")).toBe("1");
        session.run(connect);
        expect(sockets).toHaveLength(4);
        expect(sockets[1].close).toHaveBeenCalled();
        expect(session.stale).not.toHaveBeenCalled();
      } finally {
        session.cleanup();
      }
    });

    it("should keep the notification until the resume after a registration timeout answers", async () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-registration-expired");
        session.close(oldSocket, 4000);
        await vi.advanceTimersByTimeAsync(WS_NOTIFICATION_READY_TIMEOUT_MS);
        expect(sockets).toHaveLength(3);
        expect(new URL(sockets[2].url).searchParams.get("resume")).toBe("1");
        expect(session.stale).not.toHaveBeenCalled();

        session.receive(sockets[2], CONNECTION_READY);
        session.receive(sockets[2], callState(null));
        expect(session.stale).toHaveBeenCalledTimes(1);
      } finally {
        session.cleanup();
      }
    });

    it("should resume the transport normally if the registered explicit retry also stops responding", async () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        const oldSocket = session.open();
        session.tap("c-retry-also-silent");
        session.close(oldSocket, 4000);
        session.receive(sockets[1], CONNECTION_READY);
        await vi.advanceTimersByTimeAsync(PAST_REPLY_TIMEOUT_MS);
        expect(sockets).toHaveLength(3);
        expect(new URL(sockets[2].url).searchParams.get("resume")).toBe("1");
        session.receive(sockets[2], CONNECTION_READY);
        session.receive(sockets[2], callState(null));
        expect(session.stale).toHaveBeenCalledTimes(1);
      } finally {
        session.cleanup();
      }
    });

    it("should use only automatic resumes for two silent sockets of an older notification", async () => {
      vi.useFakeTimers();
      const session = testSession();
      try {
        session.open();
        session.openOther();
        session.tap("c-unknown-recipient", null);
        await vi.advanceTimersByTimeAsync(PAST_REPLY_TIMEOUT_MS);
        expect(sockets).toHaveLength(4);
        expect(sockets.slice(2).map(({ url }) => new URL(url).searchParams.get("resume"))).toEqual([
          "1",
          "1",
        ]);
        session.close(sockets[2], 4000);
        session.receive(sockets[3], CONNECTION_READY);
        session.receive(sockets[3], callState(null));
        expect(sockets).toHaveLength(4);
        expect(
          session.scope.getState(callNotificationOpenModel.$pendingNotificationCallId)
        ).toBeNull();
        expect(session.stale).not.toHaveBeenCalled();
      } finally {
        session.cleanup();
      }
    });

    it.each([false, true])(
      "should leave the other role's connection alone (closed before tap: %s)",
      (closedBeforeTap) => {
        vi.useFakeTimers();
        const session = testSession();
        try {
          const calleeSocket = session.open();
          const otherSocket = session.openOther();
          if (closedBeforeTap) session.close(otherSocket, 4000);
          session.tap("c-current-role");
          if (!closedBeforeTap) session.close(otherSocket, 4000);
          expect(sockets).toHaveLength(2);
          session.receive(calleeSocket, callState("c-current-role"));
          expect(session.scope.getState(callModel.$callPhase)).toBe("incoming");
        } finally {
          session.cleanup();
        }
      }
    );

    it("should end the call over its socket when another tab logged out", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const session = testSession();
      try {
        const socket = session.open();
        session.receive(socket, incoming("c-5"));
        localStorage.removeItem(tokenKey);
        session.run(browserSessionModel.sessionStorageChanged);
        await new Promise((resolve) => setImmediate(resolve));

        expect(socket.send).toHaveBeenCalledWith(
          JSON.stringify({ type: "call_reject", callId: "c-5" })
        );
        expect(session.scope.getState(callModel.$callPhase)).toBe("idle");
      } finally {
        session.cleanup();
      }
    });

    it("should report presence and ask for the call on the new socket, then drop a call the server no longer has", () => {
      const socket = openSocket();
      socket.onmessage?.({ data: incoming("c-4") });
      socket.onclose?.({ code: 1006 });

      appInitModel.onlineStatusChanged(true);
      const next = sockets[sockets.length - 1];
      expect(next).not.toBe(socket);
      next.onopen?.();
      next.onmessage?.({ data: CONNECTION_READY });

      expect(next.send).toHaveBeenCalledWith(
        JSON.stringify({
          type: "presence_update",
          presence: "on_screen",
          audioSuspended: false,
          videoSuspended: false,
        })
      );
      expect(next.send).toHaveBeenCalledWith(JSON.stringify({ type: "call_sync" }));
      expect(readStore(callResumeModel.$isOwnTransportLost)).toBe(false);

      next.send.mockClear();
      next.onmessage?.({ data: JSON.stringify({ type: "call_state", call: null }) });

      expect(readStore(callModel.$callPhase)).toBe("idle");
      expect(next.send).not.toHaveBeenCalled();
    });
  }
);
