import * as browserSessionModel from "./browserSession.model";
import { AUTH_PAGES } from "./session.constants";
import type { BrowserSession, SessionRole } from "./session.types";
import { clearBrowserSession, matchesSession, readBrowserSession } from "./tokenStorage.helpers";

const expireSession = async (
  role: SessionRole,
  token: string | null,
  canRedirect: (pathname: string) => boolean
): Promise<void> => {
  const current = readBrowserSession();
  if (current) {
    if (current.role !== role || current.token !== token) return;
    const cleared = await clearBrowserSession(current, true);
    browserSessionModel.sessionStorageChanged();
    if (!cleared) return;
  } else if (token) {
    return;
  }
  if (!readBrowserSession() && canRedirect(window.location.pathname)) {
    window.location.href = "/login";
  }
};

export const expireTutorSession = (token: string | null): Promise<void> =>
  expireSession("tutor", token, (pathname) => !AUTH_PAGES.includes(pathname));

export const expireStudentSession = (token: string | null): Promise<void> =>
  expireSession(
    "student",
    token,
    (pathname) => pathname !== "/login" && !pathname.startsWith("/student-invite")
  );

export const requireTutorSession = (tab: BrowserSession | null): BrowserSession => {
  const active = readBrowserSession();
  if (tab?.role !== "tutor" || active?.role !== "tutor" || !matchesSession(tab, active)) {
    throw new Error("Сессия завершена. Войдите снова.");
  }
  return active;
};
