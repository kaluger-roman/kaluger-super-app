import { createEffect, sample } from "effector";
import { createGate } from "effector-react";

import { studentUserModel, userModel } from "@entities";
import { AUTH_PAGES, browserSessionModel, SESSION_REPLACED_KEY } from "@shared";
import type { SessionRole } from "@shared";

import * as appInitModel from "./appInit.model";

export const AppGate = createGate();

const readBootOptionsFx = createEffect(() => {
  const { pathname } = window.location;
  const role: SessionRole = pathname.startsWith("/student/") ? "student" : "tutor";
  const activate = sessionStorage.getItem(SESSION_REPLACED_KEY) === null;
  if (!activate) sessionStorage.removeItem(SESSION_REPLACED_KEY);
  return { role, activate };
});

const resetTutorTabFx = createEffect(() => {
  if (!AUTH_PAGES.includes(window.location.pathname)) {
    // Drop the former account's stores without signing the displaced tab into the new account.
    sessionStorage.setItem(SESSION_REPLACED_KEY, "1");
    window.location.replace("/login");
  }
});

sample({ clock: AppGate.open, target: readBootOptionsFx });
sample({ clock: readBootOptionsFx.doneData, target: browserSessionModel.restoreSessionFx });
sample({ clock: browserSessionModel.tutorSessionEndedElsewhere, target: resetTutorTabFx });

sample({
  clock: browserSessionModel.sessionRestored,
  filter: (session) => session?.role === "tutor",
  fn: () => undefined,
  target: userModel.getProfileFx,
});

sample({
  clock: browserSessionModel.sessionRestored,
  filter: (session) => session?.role === "student",
  fn: () => undefined,
  target: studentUserModel.getCurrentStudentFx,
});

sample({
  clock: browserSessionModel.sessionRestored,
  filter: (session) => session === null,
  fn: () => undefined,
  target: appInitModel.appBootedUnauthenticated,
});

sample({
  clock: [readBootOptionsFx.fail, browserSessionModel.restoreSessionFx.fail],
  fn: () => undefined,
  target: appInitModel.appBootedUnauthenticated,
});
