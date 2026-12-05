import type { SessionRole } from "./session.types";

export const getSessionClaims = (token: string, role: SessionRole) => {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const claims: unknown = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof claims !== "object" || claims === null) return null;
    const key = role === "tutor" ? "userId" : "studentUserId";
    const candidate = claims as Record<string, unknown>;
    const owner = candidate[key];
    const version = candidate.tokenVersion ?? 0;
    return typeof owner === "string" && typeof version === "number" ? { owner, version } : null;
  } catch {
    return null;
  }
};
