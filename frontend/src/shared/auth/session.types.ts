import type { StudentSession, User } from "../types";

export type SessionRole = "tutor" | "student";

export type BrowserSession = {
  role: SessionRole;
  token: string;
  id: string | null;
  mirrorsLegacyToken?: boolean;
};

export type SignIn =
  | { role: "tutor"; flow: "login" | "verification"; token: string; user: User }
  | { role: "student"; flow: "login" | "invitation"; token: string; student: StudentSession };

export type SessionTransition = {
  previous: BrowserSession | null;
  next: BrowserSession | null;
};
