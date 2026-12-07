import { fork, allSettled, createWatch } from "effector";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import { lessonModel, userModel } from "@entities";
import { lessonListLoadHandlers } from "@entities/lesson/testSeams.helpers";
import { browserSessionModel, expireTutorSession } from "@shared";
import type { BrowserSession } from "@shared";

import { setTabRequestSession } from "../../../shared/auth/testSeams.helpers";
import type { SocketOpenParams } from "../socketConnection.types";
import { WS_RECONNECT_DELAY_MS } from "../webSocket.constants";
import {
  connectWebSocket,
  connectWebSocketFx,
  handleLessonStatusUpdate,
  webSocketClosed,
  $elsewhere,
} from "../webSocket.model";

vi.mock("@shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared")>();
  return { ...actual, expireTutorSession: vi.fn() };
});

// The generic reconnect flow is covered in socketConnection.model.test.ts; these tests pin
// what the tutor socket adds on top: token revocation and lesson updates.
// patronum `delay` keeps the scope busy until its timer fires, so allSettled calls that
// schedule a reconnect are fire-and-forget and the clock is driven explicitly.
const tutorSession: BrowserSession = { role: "tutor", token: "test-token", id: "session" };
const saveToken = (token: string) =>
  localStorage.setItem("appSession", JSON.stringify({ ...tutorSession, token }));

beforeEach(() => {
  saveToken(tutorSession.token);
  setTabRequestSession(tutorSession);
  vi.mocked(expireTutorSession).mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  localStorage.removeItem("appSession");
  vi.useRealTimers();
});

const REVOKED_CLOSE = {
  revokedToken: "test-token",
  elsewhere: null,
  callEnded: false,
  holderGone: false,
};
const HELD_ELSEWHERE = {
  revokedToken: null,
  elsewhere: "tab" as const,
  callEnded: false,
  holderGone: false,
};

const createScope = (session: BrowserSession | null = tutorSession) => {
  const connectHandler = vi.fn((_params: SocketOpenParams) => null);
  const scope = fork({
    values: [[browserSessionModel.$tabSession, session]],
    handlers: [[connectWebSocketFx, connectHandler]],
  });
  const sessionCleared = vi.fn();
  createWatch({ unit: userModel.tutorSessionCleared, scope, fn: sessionCleared });
  return { scope, connectHandler, sessionCleared };
};

describe("app/model/webSocket.model — revoked token", () => {
  it("ends the session instead of reconnecting when the server revoked the current token", async () => {
    const { scope, connectHandler } = createScope();
    await allSettled(connectWebSocket, { scope });

    void allSettled(webSocketClosed, { scope, params: REVOKED_CLOSE });
    await vi.advanceTimersByTimeAsync(WS_RECONNECT_DELAY_MS);

    expect(connectHandler).toHaveBeenCalledTimes(1);
    expect(expireTutorSession).toHaveBeenCalledTimes(1);
  });

  it("takes the connection with a fresh connect after its own password change", async () => {
    const { scope, connectHandler } = createScope();
    await allSettled(connectWebSocket, { scope });

    void allSettled(webSocketClosed, { scope, params: REVOKED_CLOSE });
    await vi.advanceTimersByTimeAsync(0);
    void allSettled(browserSessionModel.renewTutorSessionFx, {
      scope,
      params: {
        previous: tutorSession,
        response: {
          message: "Пароль успешно изменён",
          token: "fresh-token",
          user: {
            id: "u-1",
            email: "tutor@example.com",
            name: "Tutor",
            createdAt: "",
            isEmailVerified: true,
            taxEnabled: false,
          },
        },
      },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(connectHandler).toHaveBeenCalledTimes(2);
    expect(connectHandler).toHaveBeenLastCalledWith(expect.objectContaining({ resume: false }));
  });

  it("reconnects at once when another tab of this browser stored a new token", async () => {
    const { scope, connectHandler } = createScope();
    await allSettled(connectWebSocket, { scope });

    void allSettled(webSocketClosed, { scope, params: REVOKED_CLOSE });
    await vi.advanceTimersByTimeAsync(0);
    saveToken("fresh-token");
    void allSettled(browserSessionModel.sessionStorageChanged, { scope });
    await vi.advanceTimersByTimeAsync(0);

    expect(connectHandler).toHaveBeenCalledTimes(2);
    expect(connectHandler).toHaveBeenLastCalledWith(expect.objectContaining({ resume: true }));
  });

  it("reconnects with the new token when this tab replaced the revoked one", async () => {
    const { scope, connectHandler } = createScope();
    await allSettled(connectWebSocket, { scope });

    void allSettled(webSocketClosed, { scope, params: REVOKED_CLOSE });
    saveToken("fresh-token");
    await vi.advanceTimersByTimeAsync(WS_RECONNECT_DELAY_MS);

    expect(connectHandler).toHaveBeenCalledTimes(2);
    expect(expireTutorSession).not.toHaveBeenCalled();
  });

  it("retries a tab held elsewhere when another tab stored a new token", async () => {
    const { scope, connectHandler } = createScope();
    await allSettled(connectWebSocket, { scope });
    void allSettled(webSocketClosed, { scope, params: HELD_ELSEWHERE });
    await vi.advanceTimersByTimeAsync(0);
    expect(scope.getState($elsewhere)).toBe("tab");

    saveToken("fresh-token");
    void allSettled(browserSessionModel.sessionStorageChanged, { scope });
    await vi.advanceTimersByTimeAsync(0);

    expect(connectHandler).toHaveBeenCalledTimes(2);
    expect(connectHandler).toHaveBeenLastCalledWith(expect.objectContaining({ resume: true }));
  });

  it("logs out together with the holder tab when another tab removed the token", async () => {
    const { scope, connectHandler, sessionCleared } = createScope();
    await allSettled(connectWebSocket, { scope });
    localStorage.removeItem("appSession");

    await allSettled(browserSessionModel.sessionStorageChanged, { scope });

    expect(sessionCleared).toHaveBeenCalledTimes(1);
    expect(connectHandler).toHaveBeenCalledTimes(1);
  });

  it("leaves a tab without a tutor session alone when the tutor logs out elsewhere (regression: student cabinet thrown to /login)", async () => {
    const { scope, sessionCleared } = createScope(null);
    localStorage.removeItem("appSession");

    await allSettled(browserSessionModel.sessionStorageChanged, { scope });

    expect(sessionCleared).not.toHaveBeenCalled();
  });
});

describe("app/model/webSocket.model — lesson_status_updated", () => {
  it("refetches the lesson instead of writing the status back (regression: echo PUT)", async () => {
    const updateLessonHandler = vi.fn(async () => ({}) as never);
    const syncLessonHandler = vi.fn(async () => ({}) as never);
    const scope = fork({
      handlers: [
        ...lessonListLoadHandlers(),
        [lessonModel.updateLessonFx, updateLessonHandler],
        [lessonModel.syncLessonFx, syncLessonHandler],
      ],
    });

    await allSettled(handleLessonStatusUpdate, {
      scope,
      params: { lessonId: "lesson-1", status: "COMPLETED" },
    });

    expect(syncLessonHandler).toHaveBeenCalledWith("lesson-1");
    expect(updateLessonHandler).not.toHaveBeenCalled();
  });
});
