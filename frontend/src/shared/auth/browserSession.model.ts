import { attach, createEffect, createEvent, createStore, sample } from "effector";

import type { AuthResponse } from "../types";
import type { BrowserSession, SessionRole, SessionTransition, SignIn } from "./session.types";
import {
  clearBrowserSession,
  isCurrentSession,
  matchesSession,
  readBrowserSession,
  reconcileBrowserSession,
  restoreBrowserSession,
  rotateSessionToken,
  startBrowserSession,
} from "./tokenStorage.helpers";

export const $storedSession = createStore<BrowserSession | null>(null);
export const $tabSession = createStore<BrowserSession | null>(null);
export const $tutorSessionId = $tabSession.map((session) =>
  session?.role === "tutor" ? session.id : null
);
export const $studentSessionId = $tabSession.map((session) =>
  session?.role === "student" ? session.id : null
);

export const sessionStorageChanged = createEvent();
export const sessionEnded = createEvent<SessionRole>();

const sessionTransitioned = createEvent<SessionTransition>();
const readSessionFx = createEffect(reconcileBrowserSession);
const readStoredSessionFx = createEffect(() => readBrowserSession());
const activateSessionFx = attach({
  source: $tabSession,
  effect: (previous, { session, signIn }: { session: BrowserSession; signIn: SignIn }) => {
    if (!isCurrentSession(session)) throw new Error("Сессия изменена в другой вкладке.");
    sessionTransitioned({ previous, next: session });
    return signIn;
  },
});
export const restoreSessionFx = createEffect(
  async ({ role, activate }: { role: SessionRole; activate: boolean }) => {
    await restoreBrowserSession(role);
    const stored = readBrowserSession();
    return { stored, active: activate ? stored : null };
  }
);
export const signInFx = createEffect(async (signIn: SignIn) => ({
  signIn,
  session: await startBrowserSession(signIn.role, signIn.token),
}));
export const signOutFx = createEffect((session: BrowserSession) => clearBrowserSession(session));
export const renewTutorSessionFx = createEffect(
  async ({ previous, response }: { previous: BrowserSession; response: AuthResponse }) => {
    if (!response.token) return null;
    const session = await rotateSessionToken(previous, response.token);
    return session ? { session, user: response.user } : null;
  }
);

export const signInFailed = sample({
  clock: [signInFx.fail, activateSessionFx.fail],
  fn: ({ params }) => {
    const { role, flow } = "signIn" in params ? params.signIn : params;
    return { role, flow, message: "Не удалось сохранить сессию. Войдите снова." };
  },
});

// Reconcile against the current slot, rather than a potentially delayed storage event payload.
sample({ clock: sessionStorageChanged, target: readSessionFx });
const reconciled = sample({
  clock: readSessionFx.doneData,
  source: $tabSession,
  filter: (previous, current) =>
    previous !== null && (!matchesSession(previous, current) || previous.token !== current?.token),
  fn: (previous, current) => ({
    previous,
    next: previous && matchesSession(previous, current) ? current : null,
  }),
});
sample({ clock: reconciled, target: sessionTransitioned });
export const tutorSessionEndedElsewhere = sample({
  clock: reconciled,
  filter: ({ previous, next }) => previous?.role === "tutor" && next === null,
});

export const tokenRenewedElsewhere = sample({
  clock: sessionTransitioned,
  filter: ({ previous, next }) =>
    previous !== null && next !== null && matchesSession(previous, next),
  fn: ({ next }) => next!.role,
});

export const sessionRestored = restoreSessionFx.doneData.map(({ active }) => active);

sample({ clock: sessionRestored, target: $tabSession });
sample({
  clock: [signInFx.done, signOutFx.done, renewTutorSessionFx.done],
  fn: () => undefined,
  target: readStoredSessionFx,
});
sample({
  clock: [readSessionFx.doneData, readStoredSessionFx.doneData],
  target: $storedSession,
});
sample({ clock: restoreSessionFx.doneData, fn: ({ stored }) => stored, target: $storedSession });

sample({
  clock: signInFx.doneData,
  target: activateSessionFx,
});

export const signedIn = activateSessionFx.doneData;

sample({
  clock: signOutFx.doneData,
  source: $tabSession,
  filter: (previous, current) =>
    previous !== null && current !== null && matchesSession(previous, current),
  fn: (previous) => ({ previous, next: null }),
  target: sessionTransitioned,
});

sample({
  clock: sessionTransitioned,
  filter: ({ previous, next }) => previous !== null && !matchesSession(previous, next),
  fn: ({ previous }) => previous!.role,
  target: sessionEnded,
});

sample({ clock: sessionTransitioned, fn: ({ next }) => next, target: $tabSession });

export const tutorTokenRenewed = sample({
  clock: renewTutorSessionFx.doneData,
  filter: (renewed) => renewed !== null && isCurrentSession(renewed.session),
  fn: (renewed) => renewed!,
});

sample({
  clock: tutorTokenRenewed,
  fn: ({ session }) => session,
  target: $tabSession,
});
