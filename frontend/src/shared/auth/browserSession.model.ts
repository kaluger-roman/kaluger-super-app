import { attach, createEffect, createEvent, createStore, sample, scopeBind } from "effector";

import type { AuthResponse } from "../types";
import {
  getTabRequestSession,
  readRequestBrowserSession,
  setTabRequestSession,
} from "./requestSession.helpers";
import type {
  BrowserSession,
  RestoreSessionOptions,
  SessionRole,
  SessionTransition,
  SignIn,
  StartedSession,
} from "./session.types";
import {
  clearBrowserSession,
  matchesSession,
  readBrowserSession,
  reconcileBrowserSession,
  restoreBrowserSession,
  rotateSessionToken,
  startBrowserSession,
} from "./tokenStorage.helpers";

export const $storedSession = createStore<BrowserSession | null>(null);
export const $tabSession = createStore<BrowserSession | null>(null);
export const $tabRequiresNewDocument = createStore(false);
export const $tutorSessionId = $tabSession.map((session) =>
  session?.role === "tutor" ? session.id : null
);
export const $studentSessionId = $tabSession.map((session) =>
  session?.role === "student" ? session.id : null
);

export const sessionStorageChanged = createEvent();
export const sessionEnded = createEvent<SessionRole>();
export const sessionExpired = createEvent<BrowserSession>();
export const sessionRequiresNewDocument = createEvent<{ role: SessionRole; id: string }>();

const sessionTransitioned = createEvent<SessionTransition>();

const transitionSession = (transition: SessionTransition): void => {
  setTabRequestSession(transition.next);
  sessionTransitioned(transition);
};

export const getTabSessionToken = (role: SessionRole): string | null => {
  const session = getTabRequestSession();
  return session?.role === role ? session.token : null;
};

const readStoredSessionFx = createEffect(() => readBrowserSession());

const applyStoredSessionFx = attach({
  source: $tabSession,
  effect: (previous, checked: BrowserSession | null) => {
    // The slot and this tab can both change while the cross-tab lock is pending.
    const stored = readRequestBrowserSession();
    const active = previous && matchesSession(previous, stored) ? stored : null;
    const endedElsewhere = previous !== null && active === null;
    if (previous && (!active || previous.token !== active.token || previous.id !== active.id)) {
      transitionSession({ previous, next: active });
    }
    return {
      stored,
      confirmed: checked && active && matchesSession(checked, active) ? active : null,
      endedElsewhere,
    };
  },
});

const reconcileTabSessionFx = attach({
  source: $tabSession,
  effect: async (checked, forResume: boolean) => {
    // Drop a lost binding immediately, while letting the lock reconcile legacy credentials.
    const stored = readRequestBrowserSession();
    const reconcile = reconcileBrowserSession();
    const apply = scopeBind(applyStoredSessionFx, { safe: true });
    const early = !checked || !matchesSession(checked, stored) ? apply(null) : undefined;
    await Promise.all([reconcile, early]);
    return forResume ? checked : null;
  },
});

export const reconcileForegroundSessionFx = attach({
  effect: reconcileTabSessionFx,
  mapParams: (_: void) => true,
});

const activateSessionFx = attach({
  source: { previous: $tabSession, needsDocument: $tabRequiresNewDocument },
  effect: ({ previous, needsDocument }, { session, signIn }: StartedSession) => {
    const active = readBrowserSession();
    if (!active || active.id === null || !matchesSession(session, active)) {
      throw new Error("Сессия изменена в другой вкладке.");
    }
    if (needsDocument || (previous && !matchesSession(previous, active))) {
      transitionSession({ previous, next: null });
      sessionRequiresNewDocument({ role: active.role, id: active.id });
      return null;
    }
    transitionSession({ previous, next: active });
    return signIn;
  },
});
export const restoreSessionFx = createEffect(
  async ({ role, activate, expectedId }: RestoreSessionOptions) => {
    await restoreBrowserSession(role);
    const stored = readBrowserSession();
    const active = activate && (expectedId == null || stored?.id === expectedId) ? stored : null;
    setTabRequestSession(active);
    return { stored, active };
  }
);
export const signInFx = createEffect(async (signIn: SignIn) => ({
  signIn,
  session: await startBrowserSession(signIn.role, signIn.token),
}));
export const signOutFx = createEffect((session: BrowserSession) => clearBrowserSession(session));
const endTabSessionFx = createEffect((previous: BrowserSession) =>
  transitionSession({ previous, next: null })
);
export const renewTutorSessionFx = createEffect(
  async ({ previous, response }: { previous: BrowserSession; response: AuthResponse }) => {
    if (!response.token) return null;
    const session = await rotateSessionToken(previous, response.token);
    return session ? { session, user: response.user } : null;
  }
);
const bindRenewedTutorSessionFx = attach({
  source: $tabSession,
  effect: (previous, renewed: { session: BrowserSession; user: AuthResponse["user"] } | null) => {
    const active = readBrowserSession();
    if (!active || !previous || !renewed || !matchesSession(renewed.session, active)) return null;
    if (!matchesSession(previous, active)) return null;
    setTabRequestSession(active);
    return { ...renewed, session: active };
  },
});

export const signInFailed = sample({
  clock: [signInFx.fail, activateSessionFx.fail],
  fn: ({ params }) => {
    const { role, flow } = "signIn" in params ? params.signIn : params;
    return { role, flow, message: "Не удалось сохранить сессию. Войдите снова." };
  },
});

// Reconcile against the current slot, rather than a potentially delayed storage event payload.
sample({ clock: sessionStorageChanged, fn: () => false, target: reconcileTabSessionFx });
sample({ clock: reconcileTabSessionFx.doneData, target: applyStoredSessionFx });
export const sessionEndedElsewhere = sample({
  clock: applyStoredSessionFx.doneData,
  filter: ({ endedElsewhere }) => endedElsewhere,
  fn: () => undefined,
});

export const tabSessionConfirmed = applyStoredSessionFx.doneData.filterMap(
  ({ confirmed }) => confirmed ?? undefined
);

export const tokenRenewedElsewhere = sessionTransitioned.filterMap(({ previous, next }) =>
  previous && next && matchesSession(previous, next) ? next.role : undefined
);

export const sessionRestored = restoreSessionFx.doneData.map(({ active }) => active);

sample({ clock: sessionRestored, target: $tabSession });
sample({
  clock: [signInFx.done, signOutFx.done, renewTutorSessionFx.done, sessionExpired],
  fn: () => undefined,
  target: readStoredSessionFx,
});
sample({ clock: readStoredSessionFx.doneData, target: $storedSession });
sample({
  clock: applyStoredSessionFx.doneData,
  fn: ({ stored }) => stored,
  target: $storedSession,
});
sample({ clock: restoreSessionFx.doneData, fn: ({ stored }) => stored, target: $storedSession });

sample({
  clock: signInFx.doneData,
  target: activateSessionFx,
});

export const signedIn = sample({
  clock: activateSessionFx.doneData,
  filter: (signIn): signIn is SignIn => signIn !== null,
});

sample({
  clock: [signOutFx.doneData, sessionExpired],
  source: $tabSession,
  filter: (previous, current): previous is BrowserSession =>
    previous !== null && current !== null && matchesSession(previous, current),
  target: endTabSessionFx,
});

sample({
  clock: sessionTransitioned.filterMap(({ previous, next }) =>
    previous && !matchesSession(previous, next) ? previous.role : undefined
  ),
  target: sessionEnded,
});
sample({ clock: sessionEnded, fn: () => true, target: $tabRequiresNewDocument });

sample({ clock: sessionTransitioned, fn: ({ next }) => next, target: $tabSession });

export const tutorTokenRenewed = bindRenewedTutorSessionFx.doneData.filterMap(
  (renewed) => renewed ?? undefined
);

sample({ clock: renewTutorSessionFx.doneData, target: bindRenewedTutorSessionFx });

sample({
  clock: tutorTokenRenewed,
  fn: ({ session }) => session,
  target: $tabSession,
});
