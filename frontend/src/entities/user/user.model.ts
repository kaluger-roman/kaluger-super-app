import { createStore, createEvent, createEffect, sample } from "effector";

import type { User } from "@shared";
import {
  authApi,
  browserSessionModel,
  isCurrentSession,
  navigate,
  readBrowserSession,
} from "@shared";

import { verificationModel } from "../verification";

export const $user = createStore<User | null>(null);
export const $isAuthenticated = $user.map((user) => user !== null);
export const $authToken = browserSessionModel.$tabSession.map((session) =>
  session?.role === "tutor" ? session.token : null
);

export const logoutUser = createEvent();
export const tutorSessionCleared = createEvent();
export const updateUser = createEvent<User>();

export const getProfileFx = createEffect(async () => {
  const started = readBrowserSession();
  if (started?.role !== "tutor") return null;
  const user = await authApi.getProfile();
  return isCurrentSession(started) ? user : null;
});

export const redirectToLoginFx = createEffect(() => navigate("/login", { replace: true }));
export const $isLoading = getProfileFx.pending;

export const tutorProfileLoaded = sample({
  clock: getProfileFx.doneData,
  filter: (user): user is User => user !== null,
});

sample({
  clock: tutorProfileLoaded,
  target: $user,
});

sample({
  clock: tutorProfileLoaded,
  fn: (user) => (user.isEmailVerified ? null : user.email),
  target: verificationModel.setVerificationEmail,
});

sample({
  clock: browserSessionModel.signedIn,
  filter: (signIn) => signIn.role === "tutor",
  fn: (signIn) => ("user" in signIn ? signIn.user : null),
  target: $user,
});

sample({
  clock: browserSessionModel.tutorTokenRenewed,
  fn: ({ user }) => user,
  target: updateUser,
});

sample({
  clock: updateUser,
  source: $user,
  filter: (current, user) => current?.id === user.id,
  fn: (_, user) => user,
  target: $user,
});

sample({
  clock: browserSessionModel.sessionEnded,
  filter: (role) => role === "tutor",
  fn: () => undefined,
  target: tutorSessionCleared,
});

sample({
  clock: [logoutUser, tutorSessionCleared],
  fn: () => null,
  target: $user,
});

sample({
  clock: logoutUser,
  source: browserSessionModel.$tabSession,
  filter: (session) => session?.role === "tutor",
  fn: (session) => session!,
  target: browserSessionModel.signOutFx,
});

sample({ clock: logoutUser, target: redirectToLoginFx });
