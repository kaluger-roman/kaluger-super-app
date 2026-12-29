// @vitest-isolate: the browser seed works with the page's actual storage.
import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  browserSessionModel,
  readTabSessionId,
  rememberTabSessionId,
  SESSION_REPLACED_KEY,
} from "@shared/auth";

import { seedStudentAuthInBrowser } from "./student";

type SeedArgs = { studentToken: string; seedMarker: string };
type SeedScript = (args: SeedArgs) => void;

const browserPage = () => {
  const scripts: Array<() => void> = [];
  const page = {
    addInitScript: vi.fn(async (script: SeedScript, args: SeedArgs) => {
      scripts.push(() => script(args));
    }),
  } as unknown as Page;
  return { page, runInitScripts: () => scripts.forEach((script) => script()) };
};

const studentToken = (owner: string, version = 0): string =>
  `header.${btoa(JSON.stringify({ studentUserId: owner, tokenVersion: version }))}.signature`;

const setSession = (session: object) => localStorage.setItem("appSession", JSON.stringify(session));

describe("seedStudentAuthInBrowser", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("replaces a different student session while retaining device preferences", async () => {
    const oldToken = studentToken("old");
    const newToken = studentToken("new");
    setSession({ role: "student", token: oldToken, id: "old-session" });
    localStorage.setItem("studentToken", oldToken);
    localStorage.setItem("authToken", "other-role");
    localStorage.setItem("backgroundHintDismissed", "true");
    const browser = browserPage();
    await seedStudentAuthInBrowser(browser.page, newToken);
    browser.runInitScripts();
    expect(localStorage.getItem("appSession")).toBeNull();
    expect(localStorage.getItem("studentToken")).toBe(newToken);
    expect(localStorage.getItem("authToken")).toBeNull();
    expect(localStorage.getItem("backgroundHintDismissed")).toBe("true");
  });

  it("preserves the canonical session when the token changed for the same student", async () => {
    const oldToken = studentToken("student", 1);
    const currentToken = studentToken("student", 2);
    const current = { role: "student", token: currentToken, id: "current-session" };
    setSession(current);
    const browser = browserPage();
    await seedStudentAuthInBrowser(browser.page, oldToken);
    browser.runInitScripts();
    expect(JSON.parse(localStorage.getItem("appSession") ?? "null")).toEqual(current);
    expect(localStorage.getItem("studentToken")).toBe(oldToken);
  });

  it("discards a malformed canonical session even if its token matches", async () => {
    const token = studentToken("student");
    setSession({ role: "student", token });
    const browser = browserPage();
    await seedStudentAuthInBrowser(browser.page, token);
    browser.runInitScripts();
    expect(localStorage.getItem("appSession")).toBeNull();
    expect(localStorage.getItem("studentToken")).toBe(token);
  });

  it("does not restore the seeded credential after logout and reload", async () => {
    const token = studentToken("student");
    const browser = browserPage();
    await seedStudentAuthInBrowser(browser.page, token);
    browser.runInitScripts();
    expect(localStorage.getItem("studentToken")).toBe(token);
    localStorage.setItem("appSession", "null");
    localStorage.removeItem("studentToken");
    rememberTabSessionId(null);
    browser.runInitScripts();
    expect(readTabSessionId()).toBe("");
    expect(localStorage.getItem("appSession")).toBe("null");
    expect(localStorage.getItem("studentToken")).toBeNull();
  });

  it("allows explicit reseeding on the same page without replaying the old seed", async () => {
    const browser = browserPage();
    const first = studentToken("first");
    const second = studentToken("second");
    await seedStudentAuthInBrowser(browser.page, first);
    browser.runInitScripts();
    setSession({ role: "student", token: first, id: "first-session" });
    rememberTabSessionId("first-session");
    sessionStorage.setItem(SESSION_REPLACED_KEY, "1");
    await seedStudentAuthInBrowser(browser.page, second);
    browser.runInitScripts();
    expect(localStorage.getItem("appSession")).toBeNull();
    expect(localStorage.getItem("studentToken")).toBe(second);
    expect(readTabSessionId()).toBeNull();
    const { active } = await browserSessionModel.restoreSessionFx({
      role: "student",
      activate: true,
      expectedId: readTabSessionId(),
    });
    expect(active).toMatchObject({ role: "student", token: second });
    if (!active?.id) throw new Error("Expected the new student session");
    rememberTabSessionId(active.id);
    const rotated = studentToken("second", 1);
    setSession({ role: "student", token: rotated, id: active.id });
    localStorage.setItem("studentToken", rotated);
    browser.runInitScripts();
    expect(localStorage.getItem("studentToken")).toBe(rotated);
    expect(JSON.parse(localStorage.getItem("appSession") ?? "null")).toMatchObject({
      token: rotated,
      id: active.id,
    });
    expect(readTabSessionId()).toBe(active.id);
  });
});
