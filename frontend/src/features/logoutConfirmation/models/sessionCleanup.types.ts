import type { BrowserSession, SessionRole } from "@shared";

export type CleanupParams = {
  role: SessionRole;
  registration: ServiceWorkerRegistration | null;
  session: BrowserSession | null;
};
