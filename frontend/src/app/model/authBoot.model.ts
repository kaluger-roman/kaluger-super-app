import { createEffect, createEvent, createStore, sample } from "effector";
import { createGate } from "effector-react";

import { studentUserModel, userModel } from "@entities";
import {
  browserSessionModel,
  isPublicAuthPage,
  matchesSession,
  newsReturnPath,
  readRequestBrowserSession,
  readTabSessionId,
  rememberTabSessionId,
} from "@shared";
import type { SessionRole } from "@shared";

import * as appInitModel from "./appInit.model";

export const AppGate = createGate();

const $isPageVisible = createStore(false);

export const pageForegrounded = createEvent();
export const pageBackgrounded = createEvent();
export const pageRestoredFromHistory = createEvent();

const readBootOptionsFx = createEffect(() => {
  const { pathname } = window.location;
  const role: SessionRole = pathname.startsWith("/student/") ? "student" : "tutor";
  const expectedId = readTabSessionId();
  return { role, activate: expectedId !== "", expectedId };
});

const resetDisplacedTabFx = createEffect((keepInvitation: boolean) => {
  const { pathname, search, hash } = window.location;
  if (pathname === "/admin" || (!keepInvitation && isPublicAuthPage(pathname))) return;
  // Drop the former account's stores without signing the displaced tab into the new account.
  rememberTabSessionId(null);
  const destination =
    keepInvitation && pathname.startsWith("/student-invite/") ? pathname + search + hash : "/login";
  window.location.replace(destination);
});

const reopenForSessionFx = createEffect(({ role, id }: { role: SessionRole; id: string }) => {
  rememberTabSessionId(id);
  window.location.replace(
    role === "student" ? "/student/cabinet" : (newsReturnPath() ?? "/dashboard")
  );
});

const rememberTabSessionIdFx = createEffect(rememberTabSessionId);

sample({ clock: AppGate.open, target: readBootOptionsFx });
sample({ clock: readBootOptionsFx.doneData, target: browserSessionModel.restoreSessionFx });
sample({
  clock: browserSessionModel.$tabSession.updates,
  fn: (session) => session?.id ?? null,
  target: rememberTabSessionIdFx,
});

const signedOutHere = sample({
  clock: browserSessionModel.signOutFx.doneData,
  source: AppGate.status,
  filter: (mounted, session) => mounted && session !== null,
});
sample({
  clock: browserSessionModel.sessionEndedElsewhere,
  fn: () => false,
  target: resetDisplacedTabFx,
});
sample({ clock: signedOutHere, fn: () => true, target: resetDisplacedTabFx });
sample({ clock: browserSessionModel.sessionRequiresNewDocument, target: reopenForSessionFx });

sample({
  clock: pageRestoredFromHistory,
  source: browserSessionModel.$tabRequiresNewDocument,
  filter: Boolean,
  fn: () => false,
  target: resetDisplacedTabFx,
});

sample({ clock: pageForegrounded, fn: () => true, target: $isPageVisible });
sample({
  clock: pageBackgrounded,
  fn: () => false,
  target: [$isPageVisible, appInitModel.appVisibilityChanged],
});

sample({
  clock: pageForegrounded,
  source: {
    session: browserSessionModel.$tabSession,
    pending: browserSessionModel.reconcileForegroundSessionFx.pending,
  },
  filter: ({ session, pending }) =>
    !pending || (session !== null && !matchesSession(session, readRequestBrowserSession())),
  fn: () => undefined,
  target: browserSessionModel.reconcileForegroundSessionFx,
});

sample({
  clock: pageForegrounded,
  source: browserSessionModel.$tabSession,
  filter: (session) => session === null,
  fn: () => true,
  target: appInitModel.appVisibilityChanged,
});

const visibleSessionConfirmed = sample({
  clock: browserSessionModel.tabSessionConfirmed,
  source: $isPageVisible,
  filter: (visible, session) => visible && matchesSession(session, readRequestBrowserSession()),
});

sample({
  clock: visibleSessionConfirmed,
  fn: () => true,
  target: appInitModel.appVisibilityChanged,
});
sample({ clock: visibleSessionConfirmed, fn: () => undefined, target: appInitModel.appResumed });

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
