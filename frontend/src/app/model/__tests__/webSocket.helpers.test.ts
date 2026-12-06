import { afterEach, describe, expect, it, vi } from "vitest";

import { setTabRequestSession } from "../../../shared/auth/testSeams.helpers";
import { dispatchTutorMessage, resumeTutorSession } from "../webSocket.helpers";

describe("app/model/webSocket.helpers dispatchTutorMessage", () => {
  it("should pass a lesson status update to the handler", () => {
    const onLessonStatus = vi.fn();

    dispatchTutorMessage(
      { type: "lesson_status_updated", lessonId: "l-1", status: "COMPLETED" },
      onLessonStatus
    );

    expect(onLessonStatus).toHaveBeenCalledWith({ lessonId: "l-1", status: "COMPLETED" });
  });

  it("should drop a lesson status update with missing fields", () => {
    const onLessonStatus = vi.fn();

    dispatchTutorMessage({ type: "lesson_status_updated", lessonId: 1 }, onLessonStatus);

    expect(onLessonStatus).not.toHaveBeenCalled();
  });
});

describe("app/model/webSocket.helpers resumeTutorSession", () => {
  afterEach(() => {
    localStorage.removeItem("authToken");
  });

  it("should resume after a plain close or once the revoked token was replaced", () => {
    localStorage.setItem("authToken", "fresh-token");
    setTabRequestSession({ role: "tutor", token: "fresh-token", id: null });

    expect(resumeTutorSession(null)).toBe(true);
    expect(resumeTutorSession("old-token")).toBe(true);
    expect(localStorage.getItem("authToken")).toBe("fresh-token");
  });

  it("should end the session when the current token was revoked", async () => {
    localStorage.setItem("authToken", "old-token");
    setTabRequestSession({ role: "tutor", token: "old-token", id: null });

    expect(resumeTutorSession("old-token")).toBe(false);
    await vi.waitFor(() => expect(localStorage.getItem("authToken")).toBeNull());
  });
});
