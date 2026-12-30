import { combine, createStore, createEvent, createEffect, sample } from "effector";
import { createGate } from "effector-react";

import { verificationModel } from "@entities";
import {
  authApi,
  browserSessionModel,
  extractAxiosError,
  navigate,
  newsAuthPath,
  newsReturnPath,
  notificationsModel,
} from "@shared";
import type { SignIn } from "@shared";

export const LoginFormGate = createGate();

export type LoginRole = "tutor" | "student";

export const $email = createStore("");
export const $password = createStore("");
export const $loginError = createStore<string | null>(null);
export const $loginRole = createStore<LoginRole>("tutor");

export const emailChanged = createEvent<string>();
export const passwordChanged = createEvent<string>();
export const loginRoleToggled = createEvent<LoginRole>();
export const formReset = createEvent();
export const submitLogin = createEvent<{ email: string; password: string }>();

export const loginFx = createEffect(
  async ({ email, password }: { email: string; password: string }) => {
    const response = await authApi.login({ email, password });
    return { response, email };
  }
);

export const $isLoading = combine(
  loginFx.pending,
  browserSessionModel.signInFx.pending,
  (login, signIn) => login || signIn
);

const navigateToVerificationFx = createEffect(() => {
  navigate(newsAuthPath("/verify-email", newsReturnPath()), { replace: true });
});

const navigateToHomeFx = createEffect(() => {
  if (!newsReturnPath()) navigate("/", { replace: true });
});

sample({
  clock: emailChanged,
  target: $email,
});

sample({
  clock: passwordChanged,
  target: $password,
});

sample({
  clock: loginRoleToggled,
  target: $loginRole,
});

sample({
  clock: loginRoleToggled,
  fn: () => null,
  target: $loginError,
});

sample({
  clock: formReset,
  fn: () => "",
  target: [$email, $password],
});

sample({
  clock: LoginFormGate.open,
  fn: () => null,
  target: $loginError,
});

sample({
  clock: LoginFormGate.close,
  target: formReset,
});

sample({
  clock: submitLogin,
  target: loginFx,
});

// Clear error on start
sample({
  clock: loginFx,
  fn: () => null,
  target: $loginError,
});

sample({
  clock: loginFx.doneData,
  filter: ({ response }) => Boolean(response?.token),
  fn: ({ response }): SignIn => ({
    role: "tutor",
    flow: "login",
    token: response.token!,
    user: response.user,
  }),
  target: browserSessionModel.signInFx,
});

// Handle errors
sample({
  clock: loginFx.failData,
  fn: (err) => extractAxiosError(err, "Произошла ошибка"),
  target: $loginError,
});

const verificationLoginError = sample({
  clock: loginFx.failData,
  source: { email: $email },
  filter: ({ email }, err: Error & { error?: unknown }) => {
    const axiosError = err as { response?: { status?: number } } | undefined;
    return axiosError?.response?.status === 403 && Boolean(email);
  },
});

sample({
  clock: verificationLoginError,
  fn: ({ email }) => email,
  target: verificationModel.setVerificationEmail,
});

sample({
  clock: verificationLoginError,
  fn: () => "Подтвердите email для входа в систему",
  target: notificationsModel.showWarningEvent,
});

sample({
  clock: verificationLoginError,
  target: navigateToVerificationFx,
});

const verifiedLogin = sample({
  clock: browserSessionModel.signedIn,
  filter: (signIn) =>
    signIn.role === "tutor" && signIn.flow === "login" && signIn.user.isEmailVerified,
  fn: () => undefined,
});
sample({ clock: verifiedLogin, fn: () => null, target: verificationModel.setVerificationEmail });
sample({ clock: verifiedLogin, target: navigateToHomeFx });

sample({
  clock: browserSessionModel.signInFailed,
  filter: ({ role, flow }) => role === "tutor" && flow === "login",
  fn: ({ message }) => message,
  target: $loginError,
});
