import * as browserSessionModel from "./browserSession.model";
import { newsAuthPath } from "./newsNavigation.helpers";
import { isPublicAuthPage } from "./session.constants";
import type { BrowserSession, SessionRole } from "./session.types";
import { readTabSessionId, rememberTabSessionId } from "./tabSessionStorage.helpers";
import { clearBrowserSession, matchesSession, readBrowserSession } from "./tokenStorage.helpers";

const expireSession = async (
  role: SessionRole,
  token: string | null,
  expectedSession?: BrowserSession | null
): Promise<BrowserSession | null> => {
  const current = readBrowserSession();
  if (
    (expectedSession === null && current !== null) ||
    (expectedSession && !matchesSession(expectedSession, current))
  ) {
    return null;
  }
  if (current ? current.role !== role || current.token !== token : token !== null) return null;

  const cleared = current && (await clearBrowserSession(current, true));
  if (cleared) {
    browserSessionModel.sessionExpired(cleared);
  } else if (current) {
    browserSessionModel.sessionStorageChanged();
    return null;
  }
  const expectedId = readTabSessionId();
  const shouldRedirect = cleared ? !expectedId || expectedId === cleared.id : !readBrowserSession();
  if (shouldRedirect && !isPublicAuthPage(window.location.pathname)) {
    if (cleared) rememberTabSessionId(null);
    window.location.replace(
      newsAuthPath("/login", role === "tutor" ? window.location.pathname : null)
    );
  }
  return cleared;
};

export const expireTutorSession = (
  token: string | null,
  expectedSession?: BrowserSession | null
): Promise<BrowserSession | null> => expireSession("tutor", token, expectedSession);

export const expireStudentSession = (
  token: string | null,
  expectedSession?: BrowserSession | null
): Promise<BrowserSession | null> => expireSession("student", token, expectedSession);

export const requireTutorSession = (tab: BrowserSession | null): BrowserSession => {
  const active = readBrowserSession();
  if (tab?.role !== "tutor" || active?.role !== "tutor" || !matchesSession(tab, active)) {
    throw new Error("Сессия завершена. Войдите снова.");
  }
  return active;
};
