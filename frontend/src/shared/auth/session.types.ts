import type { StudentSession, User } from "../types";

export type SessionRole = "tutor" | "student";

export type BrowserSession = {
  role: SessionRole;
  token: string;
  id: string | null;
  mirrorsLegacyToken?: boolean;
};

export type RestoreSessionOptions = {
  role: SessionRole;
  activate: boolean;
  expectedId?: string | null;
};

export type SignIn =
  | { role: "tutor"; flow: "login" | "verification"; token: string; user: User }
  | { role: "student"; flow: "login" | "invitation"; token: string; student: StudentSession };

export type StartedSession = { session: BrowserSession; signIn: SignIn };

export type SessionTransition = {
  previous: BrowserSession | null;
  next: BrowserSession | null;
};
