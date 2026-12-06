import type { GenericAbortSignal } from "axios";

import type { BrowserSession } from "../auth";

export type RequestSession = {
  session: BrowserSession | null;
  signal: AbortSignal;
  callerSignal?: GenericAbortSignal;
};

export type ExpireSession = (
  token: string | null,
  session: BrowserSession | null
) => Promise<BrowserSession | null>;
