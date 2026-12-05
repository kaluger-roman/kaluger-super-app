import { createEffect, createEvent, createStore, sample } from "effector";
import { createGate } from "effector-react";

import type { StudentSession } from "@shared";
import {
  browserSessionModel,
  getStudentToken,
  isCurrentSession,
  readBrowserSession,
  studentAuthApi,
} from "@shared";

export const StudentCabinetGate = createGate();

export const $studentSession = createStore<StudentSession | null>(null);
export const $isStudentAuthenticated = $studentSession.map((session) => session !== null);
export const $isStudentEmailVerified = $studentSession.map((session) =>
  session ? session.isEmailVerified : false
);

export const studentLoggedOut = createEvent();
export const studentSessionUpdated = createEvent<StudentSession>();
export const studentSessionCleared = createEvent();

export const getCurrentStudentFx = createEffect(async () => {
  const started = readBrowserSession();
  if (started?.role !== "student") return null;
  const student = await studentAuthApi.getProfile();
  return isCurrentSession(started) ? student : null;
});

export const studentLogoutFx = createEffect(async (token: string) => {
  try {
    await studentAuthApi.logout(token);
  } catch {
    // The local session has already been cleared.
  }
});

export const $isLoadingStudent = getCurrentStudentFx.pending;

export const studentProfileLoaded = sample({
  clock: getCurrentStudentFx.doneData,
  filter: (student): student is StudentSession => student !== null,
});

sample({ clock: studentProfileLoaded, target: studentSessionUpdated });

sample({
  clock: StudentCabinetGate.open,
  source: $studentSession,
  filter: (session) => session === null && getStudentToken() !== null,
  target: getCurrentStudentFx,
});

sample({
  clock: browserSessionModel.signedIn,
  filter: (signIn) => signIn.role === "student",
  fn: (signIn) => ("student" in signIn ? signIn.student : null),
  target: $studentSession,
});

sample({ clock: studentSessionUpdated, target: $studentSession });

sample({
  clock: studentLoggedOut,
  source: browserSessionModel.$tabSession,
  filter: (session) => session?.role === "student",
  fn: (session) => session!,
  target: browserSessionModel.signOutFx,
});

sample({
  clock: browserSessionModel.signOutFx.doneData,
  filter: (session) => session?.role === "student",
  fn: (session) => session!.token,
  target: studentLogoutFx,
});

sample({
  clock: browserSessionModel.sessionEnded,
  filter: (role) => role === "student",
  fn: () => undefined,
  target: studentSessionCleared,
});

sample({
  clock: studentSessionCleared,
  fn: () => null,
  target: $studentSession,
});
