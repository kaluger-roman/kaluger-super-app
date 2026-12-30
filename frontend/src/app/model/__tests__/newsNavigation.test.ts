import { allSettled, fork } from "effector";
import { afterEach, describe, it, expect, vi } from "vitest";

import { loginFormModel } from "@features/auth";
import { isNewsArticlePath, newsAuthPath, newsReturnPath, navigate } from "@shared";

vi.mock("@shared", async () => ({
  ...(await vi.importActual("@shared")),
  navigate: vi.fn(),
}));

describe("news navigation", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.clearAllMocks();
  });

  it("preserves a validated article through login and email verification only on the current auth URL", () => {
    const article = "/news/n-1.0_test";
    const login = newsAuthPath("/login", article);
    expect(login).toBe("/login?news=n-1.0_test");
    window.history.replaceState(null, "", login);
    expect(newsReturnPath()).toBe(article);
    const verify = newsAuthPath("/verify-email", newsReturnPath());
    window.history.replaceState(null, "", verify);
    expect(newsReturnPath()).toBe(article);
    window.history.replaceState(null, "", article);
    expect(newsReturnPath()).toBeNull();
    window.history.replaceState(null, "", "/login");
    expect(newsReturnPath()).toBeNull();
  });

  it.each([
    "https://example.com",
    "//example.com",
    "..",
    "a/../b",
    "x?call=id",
    "x#fragment",
    "%2fother",
    "x\\y",
    "a\nb",
    "has-unread",
    "HAS-UNREAD",
    "Has-Unread",
  ])("rejects redirect or malformed id %j", (id) => {
    const route = "/news/" + id;
    expect(isNewsArticlePath(route)).toBe(false);
    expect(newsAuthPath("/login", route)).toBe("/login");
    window.history.replaceState(null, "", "/login?news=" + encodeURIComponent(id));
    expect(newsReturnPath()).toBeNull();
  });

  it("does not preserve an auth query across roles or unrelated navigation", () => {
    for (const path of ["/student/cabinet", "/register", "/dashboard", "/news"]) {
      window.history.replaceState(null, "", path + "?news=example");
      expect(newsReturnPath()).toBeNull();
    }
    expect(newsAuthPath("/login", "/dashboard")).toBe("/login");
  });

  it("keeps the article when an unverified login also triggers the registration model", async () => {
    window.history.replaceState(null, "", "/login?news=n-1.0_test");
    const email = "teacher@example.com";
    const scope = fork({
      handlers: [
        [loginFormModel.loginFx, vi.fn().mockRejectedValue({ response: { status: 403 } })],
      ],
    });
    await allSettled(loginFormModel.emailChanged, { scope, params: email });
    await allSettled(loginFormModel.submitLogin, { scope, params: { email, password: "example" } });
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/verify-email?news=n-1.0_test", {
      replace: true,
    });
  });
});
