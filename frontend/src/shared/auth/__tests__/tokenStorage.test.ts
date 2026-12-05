import { describe, expect, it, vi } from "vitest";

import { SESSION_STORAGE_KEY, STUDENT_TOKEN_KEY, TUTOR_TOKEN_KEY } from "../session.constants";
import {
  clearBrowserSession,
  getStudentToken,
  getTutorToken,
  reconcileBrowserSession,
  restoreBrowserSession,
  rotateSessionToken,
  startBrowserSession,
} from "../tokenStorage.helpers";

const tutorToken = (tokenVersion?: number) =>
  `header.${btoa(JSON.stringify({ userId: "tutor-1", tokenVersion }))}.signature`;

describe("browser session storage", () => {
  it("migrates a student-only profile", async () => {
    localStorage.setItem(STUDENT_TOKEN_KEY, "student");

    expect(await restoreBrowserSession()).toMatchObject({ role: "student", token: "student" });
    expect(getStudentToken()).toBe("student");
    expect(getTutorToken()).toBeNull();
    expect(localStorage.getItem(STUDENT_TOKEN_KEY)).toBe("student");
  });

  it("migrates a profile with legacy sessions to the tutor and never restores the old student", async () => {
    localStorage.setItem(TUTOR_TOKEN_KEY, "tutor");
    localStorage.setItem(STUDENT_TOKEN_KEY, "student");

    const session = await restoreBrowserSession();
    expect(session).toMatchObject({ role: "tutor", token: "tutor" });
    expect(getTutorToken()).toBe("tutor");
    expect(getStudentToken()).toBeNull();
    expect(localStorage.getItem(TUTOR_TOKEN_KEY)).toBe("tutor");
    expect(localStorage.getItem(STUDENT_TOKEN_KEY)).toBeNull();

    await clearBrowserSession(session!);
    localStorage.setItem(STUDENT_TOKEN_KEY, "student");

    expect(await restoreBrowserSession()).toBeNull();
    expect(getStudentToken()).toBeNull();
  });

  it("keeps the role of the opened cabinet when repairing two legacy tokens", async () => {
    localStorage.setItem(TUTOR_TOKEN_KEY, "tutor");
    localStorage.setItem(STUDENT_TOKEN_KEY, "student");

    const session = await restoreBrowserSession("student");

    expect(session).toMatchObject({ role: "student", token: "student" });
    expect(getTutorToken()).toBeNull();
    expect(localStorage.getItem(TUTOR_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(STUDENT_TOKEN_KEY)).toBe("student");

    localStorage.setItem(TUTOR_TOKEN_KEY, "legacy-tab-tutor");
    expect(await restoreBrowserSession()).toEqual(session);
    expect(localStorage.getItem(TUTOR_TOKEN_KEY)).toBeNull();
    expect(getStudentToken()).toBe("student");
  });

  it("restores no session after logout in a tab using the old storage key", async () => {
    localStorage.setItem(TUTOR_TOKEN_KEY, "tutor");
    await restoreBrowserSession();

    localStorage.removeItem(TUTOR_TOKEN_KEY);

    expect(await restoreBrowserSession()).toBeNull();
    expect(getTutorToken()).toBeNull();
  });

  it.each([0, 1])(
    "accepts version %i for the same account from a tab using the old storage key",
    async (version) => {
      localStorage.setItem(TUTOR_TOKEN_KEY, tutorToken());
      const active = await restoreBrowserSession();

      localStorage.setItem(TUTOR_TOKEN_KEY, tutorToken(version));

      expect(await reconcileBrowserSession()).toEqual({ ...active, token: tutorToken(version) });
      expect(getTutorToken()).toBe(tutorToken(version));
      expect(localStorage.getItem(TUTOR_TOKEN_KEY)).toBe(tutorToken(version));
    }
  );

  it("ignores a late 401 after an old tab has written a renewed token", async () => {
    localStorage.setItem(TUTOR_TOKEN_KEY, tutorToken(0));
    const active = await restoreBrowserSession();
    if (!active) throw new Error("Expected a restored session");

    localStorage.setItem(TUTOR_TOKEN_KEY, tutorToken(1));

    expect(await clearBrowserSession(active, true)).toBeNull();
    expect(getTutorToken()).toBe(tutorToken(1));
  });

  it("keeps the renewed session when storage cannot fit the legacy copy", async () => {
    localStorage.setItem(TUTOR_TOKEN_KEY, tutorToken(0));
    const active = await restoreBrowserSession();
    if (!active) throw new Error("Expected a restored session");
    const setItem = localStorage.setItem.bind(localStorage);
    const storageWrite = vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      if (key === TUTOR_TOKEN_KEY && value === tutorToken(1)) {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      }
      setItem(key, value);
    });

    try {
      expect(await rotateSessionToken(active, tutorToken(1))).toMatchObject({
        token: tutorToken(1),
      });
      expect(localStorage.getItem(TUTOR_TOKEN_KEY)).toBeNull();
      expect(await restoreBrowserSession()).toMatchObject({ token: tutorToken(1) });
    } finally {
      storageWrite.mockRestore();
    }
  });

  it("keeps the same session when a second tab signs in to the same student account", async () => {
    const first = `header.${btoa(JSON.stringify({ studentUserId: "student-1", tokenVersion: 0 }))}.first`;
    const second = `header.${btoa(JSON.stringify({ studentUserId: "student-1", tokenVersion: 0 }))}.second`;
    const active = await startBrowserSession("student", first);

    expect(await startBrowserSession("student", second)).toEqual({ ...active, token: second });
  });

  it("keeps the session when a newly verified tutor signs in again", async () => {
    const verified = await startBrowserSession("tutor", tutorToken());

    expect(await startBrowserSession("tutor", tutorToken(0))).toEqual({
      ...verified,
      token: tutorToken(0),
    });
  });

  it("only keeps the newest credential update for one session", async () => {
    const active = await startBrowserSession("tutor", tutorToken(0));

    await rotateSessionToken(active, tutorToken(1));
    expect(await rotateSessionToken(active, tutorToken(2))).toMatchObject({ token: tutorToken(2) });
    expect(await rotateSessionToken(active, tutorToken(1))).toBeNull();
    expect(getTutorToken()).toBe(tutorToken(2));
  });

  it("keeps the renewed token when an older login response arrives", async () => {
    const active = await startBrowserSession("tutor", tutorToken(0));
    await rotateSessionToken(active, tutorToken(1));

    await expect(startBrowserSession("tutor", tutorToken(0))).rejects.toThrow();
    expect(getTutorToken()).toBe(tutorToken(1));
  });

  it("stores only the latest signed-in role even when both sign-ins start together", async () => {
    const [, student] = await Promise.all([
      startBrowserSession("tutor", "tutor"),
      startBrowserSession("student", "student"),
    ]);

    expect(localStorage.getItem(SESSION_STORAGE_KEY)).toBe(JSON.stringify(student));
    expect(getTutorToken()).toBeNull();
    expect(getStudentToken()).toBe("student");
  });

  it("preserves the session identity when the token is renewed", async () => {
    const session = await startBrowserSession("tutor", "old-tutor-token");

    expect(await rotateSessionToken(session, "new-tutor-token")).toEqual({
      ...session,
      token: "new-tutor-token",
    });
    expect(getTutorToken()).toBe("new-tutor-token");
    expect(await clearBrowserSession(session, true)).toBeNull();
    expect(getTutorToken()).toBe("new-tutor-token");
  });

  it("ignores an old logout or rotation after the student signed in", async () => {
    const tutor = await startBrowserSession("tutor", "tutor");
    const student = await startBrowserSession("student", "student");

    expect(await rotateSessionToken(tutor, "changed-tutor")).toBeNull();
    expect(await clearBrowserSession(tutor)).toBeNull();
    expect(await restoreBrowserSession()).toEqual(student);
  });
});
