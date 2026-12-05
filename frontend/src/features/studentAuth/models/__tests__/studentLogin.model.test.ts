import { allSettled, fork } from "effector";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { userModel } from "@entities";
import { getStudentToken, getTutorToken, studentAuthApi } from "@shared";

import * as model from "../studentLogin.model";

vi.mock("@shared", async () => {
  const actual = await vi.importActual<typeof import("@shared")>("@shared");
  return {
    ...actual,
    studentAuthApi: {
      ...actual.studentAuthApi,
      login: vi.fn(),
    },
    navigate: vi.fn(),
  };
});

describe("features/studentAuth/models/studentLogin.model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls studentAuthApi.login when studentLoginRequested fires", async () => {
    vi.mocked(studentAuthApi.login).mockResolvedValueOnce({
      token: "jwt",
      student: {
        id: "su-1",
        email: "s@example.com",
        name: "S",
        isEmailVerified: true,
        tutor: { name: "T" },
      },
    });

    const scope = fork();
    await allSettled(model.studentLoginRequested, {
      scope,
      params: { email: "s@example.com", password: "GoodPass1" },
    });

    expect(studentAuthApi.login).toHaveBeenCalledWith({
      email: "s@example.com",
      password: "GoodPass1",
    });
    expect(scope.getState(model.$studentLoginError)).toBeNull();
  });

  it("captures axios error message on failure", async () => {
    vi.mocked(studentAuthApi.login).mockRejectedValueOnce({
      response: { data: { error: "Неверный email или пароль" } },
    });

    const scope = fork();
    await allSettled(model.studentLoginRequested, {
      scope,
      params: { email: "x@example.com", password: "bad" },
    });

    expect(scope.getState(model.$studentLoginError)).toBe("Неверный email или пароль");
  });

  it("clears the lingering authToken on successful student login", async () => {
    vi.mocked(studentAuthApi.login).mockResolvedValueOnce({
      token: "jwt",
      student: {
        id: "su-1",
        email: "s@example.com",
        name: "S",
        isEmailVerified: true,
        tutor: { name: "T" },
      },
    });
    localStorage.setItem("authToken", "stale-tutor-token");

    const scope = fork();
    await allSettled(model.studentLoginRequested, {
      scope,
      params: { email: "s@example.com", password: "GoodPass1" },
    });

    expect(getTutorToken()).toBeNull();
    expect(getStudentToken()).toBe("jwt");
    expect(scope.getState(userModel.$user)).toBeNull();
  });

  it("clears the previous error when a new login is requested", async () => {
    vi.mocked(studentAuthApi.login).mockResolvedValueOnce({
      token: "jwt",
      student: {
        id: "su-1",
        email: "s@example.com",
        name: "S",
        isEmailVerified: true,
        tutor: null,
      },
    });

    const scope = fork({
      values: [[model.$studentLoginError, "Старая ошибка"]],
    });
    await allSettled(model.studentLoginRequested, {
      scope,
      params: { email: "s@example.com", password: "GoodPass1" },
    });

    expect(scope.getState(model.$studentLoginError)).toBeNull();
  });
});
