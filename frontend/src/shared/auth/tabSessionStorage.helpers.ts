import { SESSION_REPLACED_KEY } from "./session.constants";

const TAB_SESSION_KEY = "appTabSession";

export const readTabSessionId = (): string | null =>
  sessionStorage.getItem(TAB_SESSION_KEY) ??
  (sessionStorage.getItem(SESSION_REPLACED_KEY) === null ? null : "");

export const rememberTabSessionId = (id: string | null): void => {
  // An empty value keeps this tab signed out across a document reload.
  sessionStorage.setItem(TAB_SESSION_KEY, id ?? "");
  sessionStorage.removeItem(SESSION_REPLACED_KEY);
};
