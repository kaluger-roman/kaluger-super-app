import { combine, createEffect, createEvent, createStore, sample } from "effector";

import { loginFormModel } from "@features/auth/models";
import type { SignIn, StudentAuthResponse, StudentLoginRequest } from "@shared";
import { browserSessionModel, navigate, studentAuthApi } from "@shared";

import { extractAxiosError } from "./studentAuth.helpers";

export const studentLoginRequested = createEvent<StudentLoginRequest>();

export const $studentLoginError = createStore<string | null>(null);

export const studentLoginFx = createEffect(
  async (dto: StudentLoginRequest): Promise<StudentAuthResponse> => studentAuthApi.login(dto)
);

const navigateToStudentCabinetFx = createEffect(() => {
  navigate("/student/cabinet", { replace: true });
});

export const $isLoggingIn = combine(
  studentLoginFx.pending,
  browserSessionModel.signInFx.pending,
  (login, signIn) => login || signIn
);

sample({ clock: studentLoginRequested, target: studentLoginFx });

sample({
  clock: studentLoginRequested,
  fn: () => null,
  target: $studentLoginError,
});

sample({
  clock: studentLoginFx.doneData,
  fn: (data): SignIn => ({ ...data, role: "student", flow: "login" }),
  target: browserSessionModel.signInFx,
});

sample({
  clock: browserSessionModel.signedIn,
  filter: (signIn) => signIn.role === "student" && signIn.flow === "login",
  fn: () => undefined,
  target: navigateToStudentCabinetFx,
});

sample({
  clock: studentLoginFx.failData,
  fn: extractAxiosError,
  target: $studentLoginError,
});

sample({
  clock: loginFormModel.loginRoleToggled,
  fn: () => null,
  target: $studentLoginError,
});

sample({
  clock: browserSessionModel.signInFailed,
  filter: ({ role, flow }) => role === "student" && flow === "login",
  fn: ({ message }) => message,
  target: $studentLoginError,
});
