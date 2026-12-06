import { STUDENT_TOKEN_KEY, TUTOR_TOKEN_KEY } from "./session.constants";
import type { BrowserSession } from "./session.types";
import { readBrowserSession } from "./tokenStorage.helpers";

// Native transports retain a document binding, while the browser slot supplies the credential.
let matchesTab: ((session: BrowserSession) => boolean) | null = null;
let controller = new AbortController();

export const hasTabRequestBinding = (): boolean => matchesTab !== null;

export const getTabRequestSignal = (): AbortSignal => controller.signal;

export const setTabRequestSession = (session: BrowserSession | null): void => {
  const sameSession = session ? matchesTab?.(session) : matchesTab === null;
  if (session) {
    const { role, id } = session;
    if (id === null) {
      const { token } = session;
      matchesTab = (stored) => stored.role === role && stored.token === token;
    } else {
      matchesTab = (stored) => stored.role === role && stored.id === id;
    }
  } else {
    matchesTab = null;
  }
  if (!sameSession) {
    const previous = controller;
    controller = new AbortController();
    previous.abort();
  }
};

export const readRequestBrowserSession = (): BrowserSession | null => {
  const session = readBrowserSession();
  if (session?.mirrorsLegacyToken) {
    const key = session.role === "tutor" ? TUTOR_TOKEN_KEY : STUDENT_TOKEN_KEY;
    if (!localStorage.getItem(key)) return null;
  }
  return session;
};

export const getTabRequestSession = (
  stored = readRequestBrowserSession()
): BrowserSession | null => (stored && matchesTab?.(stored) ? stored : null);
