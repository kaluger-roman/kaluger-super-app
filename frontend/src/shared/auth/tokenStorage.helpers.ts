import { SESSION_STORAGE_KEY, STUDENT_TOKEN_KEY, TUTOR_TOKEN_KEY } from "./session.constants";
import type { BrowserSession, SessionRole } from "./session.types";
import { getSessionClaims } from "./sessionToken.helpers";

export const readBrowserSession = (preferredRole: SessionRole = "tutor"): BrowserSession | null => {
  const stored = localStorage.getItem(SESSION_STORAGE_KEY);
  if (stored !== null) {
    try {
      const session = JSON.parse(stored) as BrowserSession | null;
      if (
        session &&
        (session.role === "tutor" || session.role === "student") &&
        typeof session.token === "string" &&
        typeof session.id === "string"
      ) {
        return session;
      }
    } catch {
      return null;
    }
    return null;
  }

  const studentToken = localStorage.getItem(STUDENT_TOKEN_KEY);
  if (studentToken && preferredRole === "student") {
    return { role: "student", token: studentToken, id: null };
  }
  const tutorToken = localStorage.getItem(TUTOR_TOKEN_KEY);
  if (tutorToken) return { role: "tutor", token: tutorToken, id: null };
  return studentToken ? { role: "student", token: studentToken, id: null } : null;
};

export const matchesSession = (session: BrowserSession, current: BrowserSession | null): boolean =>
  current !== null &&
  current.role === session.role &&
  (session.id === null || current.id === null
    ? current.token === session.token
    : current.id === session.id);

export const isCurrentSession = (session: BrowserSession | null): boolean =>
  session !== null && matchesSession(session, readBrowserSession());

const getToken = (role: SessionRole): string | null => {
  const session = readBrowserSession();
  return session?.role === role ? session.token : null;
};

export const getTutorToken = (): string | null => getToken("tutor");
export const getStudentToken = (): string | null => getToken("student");

const legacyKey = (role: SessionRole) => (role === "tutor" ? TUTOR_TOKEN_KEY : STUDENT_TOKEN_KEY);

const syncLegacyKeys = (session: BrowserSession | null): void => {
  for (const role of ["tutor", "student"] as const) {
    const key = legacyKey(role);
    if (session?.role === role && session.mirrorsLegacyToken) {
      localStorage.setItem(key, session.token);
    } else {
      localStorage.removeItem(key);
    }
  }
};

// Keep a signed-out marker so a legacy key cannot resurrect a migrated session.
const writeSession = (session: BrowserSession | null): void => {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  try {
    syncLegacyKeys(session);
  } catch (error) {
    if (
      !session?.mirrorsLegacyToken ||
      !(error instanceof DOMException) ||
      error.name !== "QuotaExceededError"
    )
      throw error;
    // Keep the new credential if only the extra copy no longer fits.
    const { role, token, id } = session;
    const canonical = { role, token, id };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(canonical));
    syncLegacyKeys(canonical);
  }
};

const sameAccount = (current: BrowserSession, token: string): boolean => {
  if (current.token === token) return true;
  const owner = getSessionClaims(current.token, current.role)?.owner;
  return owner !== undefined && owner === getSessionClaims(token, current.role)?.owner;
};

const compareTokenVersions = (current: BrowserSession, token: string): number | null => {
  const active = getSessionClaims(current.token, current.role);
  const candidate = getSessionClaims(token, current.role);
  return active && candidate && candidate.owner === active.owner
    ? candidate.version - active.version
    : null;
};

const reconcileLegacyKeys = (current: BrowserSession | null): BrowserSession | null => {
  if (!current?.mirrorsLegacyToken) {
    syncLegacyKeys(current);
    return current;
  }
  const token = localStorage.getItem(legacyKey(current.role));
  if (!token) {
    // An open tab running the old bundle signed out by removing its key.
    writeSession(null);
    return null;
  }
  if (token === current.token) {
    localStorage.removeItem(legacyKey(current.role === "tutor" ? "student" : "tutor"));
    return current;
  }
  const versionDifference = compareTokenVersions(current, token);
  const next =
    versionDifference !== null && versionDifference >= 0
      ? { ...current, token }
      : { ...current, mirrorsLegacyToken: false };
  writeSession(next);
  return next;
};

const readReconciledSession = (): BrowserSession | null => {
  const current = readBrowserSession();
  return current?.id === null ? current : reconcileLegacyKeys(current);
};

const hasLegacyToken = (session: BrowserSession): boolean =>
  localStorage.getItem(legacyKey(session.role)) === session.token;

// The slot is a single write. Web Locks also serialize compare-and-update operations across tabs.
const withSessionLock = async <T>(update: () => T): Promise<T> =>
  navigator.locks ? navigator.locks.request(SESSION_STORAGE_KEY, update) : update();

const newSessionId = (): string =>
  crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-");

export const restoreBrowserSession = (
  preferredRole?: SessionRole
): Promise<BrowserSession | null> =>
  withSessionLock(() => {
    const session = readBrowserSession(preferredRole);
    if (session?.id !== null) return reconcileLegacyKeys(session);
    // The old bundle still reads its legacy key. Keeping the same credential avoids ending its call.
    const migrated = { ...session, id: newSessionId(), mirrorsLegacyToken: true };
    writeSession(migrated);
    return migrated;
  });

export const startBrowserSession = (role: SessionRole, token: string): Promise<BrowserSession> =>
  withSessionLock(() => {
    const previous = readReconciledSession();
    const same = previous?.role === role && sameAccount(previous, token);
    if (same && (compareTokenVersions(previous, token) ?? 0) < 0) {
      throw new Error("Сессия изменена в другой вкладке.");
    }
    const session = {
      role,
      token,
      id: (same ? previous.id : null) ?? newSessionId(),
      mirrorsLegacyToken: same && hasLegacyToken(previous),
    };
    writeSession(session);
    return session;
  });

export const rotateSessionToken = (
  previous: BrowserSession,
  token: string
): Promise<BrowserSession | null> =>
  withSessionLock(() => {
    const current = readReconciledSession();
    if (!current || !matchesSession(previous, current)) return null;
    if (current.token !== previous.token && (compareTokenVersions(current, token) ?? 0) <= 0) {
      return null;
    }
    const next = {
      ...current,
      token,
      id: current.id ?? newSessionId(),
      mirrorsLegacyToken: hasLegacyToken(current),
    };
    writeSession(next);
    return next;
  });

export const clearBrowserSession = (
  previous: BrowserSession,
  exactToken = false
): Promise<BrowserSession | null> =>
  withSessionLock(() => {
    const current = readReconciledSession();
    if (
      !current ||
      !matchesSession(previous, current) ||
      (exactToken && current.token !== previous.token)
    ) {
      return null;
    }
    writeSession(null);
    return current;
  });

export const reconcileBrowserSession = (): Promise<BrowserSession | null> =>
  withSessionLock(readReconciledSession);

export const isSessionStorageEvent = (event: StorageEvent): boolean =>
  event.storageArea === localStorage &&
  (event.key === SESSION_STORAGE_KEY ||
    event.key === null ||
    event.key === TUTOR_TOKEN_KEY ||
    event.key === STUDENT_TOKEN_KEY);
