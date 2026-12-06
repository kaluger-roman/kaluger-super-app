import axios, { AxiosError, CanceledError } from "axios";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";

import { createApiClient, throwRequestError } from "./client";
import type { ExpireSession, RequestSession } from "./sessionClient.types";
import {
  getTabRequestSession,
  getTabRequestSignal,
  hasTabRequestBinding,
  matchesSession,
  readRequestBrowserSession,
} from "../auth";
import type { BrowserSession, SessionRole } from "../auth";

const staleRequest = () => new CanceledError("Сессия изменена.");

const requireCurrentRequest = (context: RequestSession): BrowserSession | null => {
  if (context.callerSignal?.aborted) throw new CanceledError();
  if (context.signal.aborted) throw staleRequest();
  const stored = readRequestBrowserSession();
  const tab = getTabRequestSession(stored);
  const { session } = context;
  const isCurrent = session
    ? matchesSession(session, tab)
    : !hasTabRequestBinding() && stored === null;
  if (!isCurrent) throw staleRequest();
  return stored;
};

const sendWithSessionSignal = async (
  adapter: AxiosAdapter,
  config: InternalAxiosRequestConfig,
  sessionSignal: AbortSignal
) => {
  const callerSignal = config.signal;
  const controller = new AbortController();
  const abort = () => controller.abort();
  callerSignal?.addEventListener?.("abort", abort);
  sessionSignal.addEventListener("abort", abort);
  config.signal = controller.signal;
  try {
    return await adapter(config);
  } finally {
    callerSignal?.removeEventListener?.("abort", abort);
    sessionSignal.removeEventListener("abort", abort);
  }
};

export const createSessionClient = (role: SessionRole, expire: ExpireSession) => {
  const client = createApiClient();
  const requests = new WeakMap<InternalAxiosRequestConfig, RequestSession>();

  const requireRequestContext = (config: InternalAxiosRequestConfig) => {
    const context = requests.get(config);
    if (!context) throw staleRequest();
    return context;
  };

  client.interceptors.request.use(
    (config) => {
      const context = requireRequestContext(config);
      const { session, signal } = context;
      const adapter = axios.getAdapter(config.adapter);
      config.adapter = (request) => {
        const stored = requireCurrentRequest(context);
        const authorization = request.headers.get("Authorization");
        if (session?.role === role && stored) {
          const tabAuthorization = `Bearer ${session.token}`;
          const currentAuthorization = `Bearer ${stored.token}`;
          if (!request.headers.has("Authorization")) {
            request.headers.set("Authorization", currentAuthorization);
          } else if (authorization !== tabAuthorization && authorization !== currentAuthorization) {
            throw staleRequest();
          }
        } else if (session || (authorization != null && authorization !== false)) {
          throw staleRequest();
        }
        return sendWithSessionSignal(adapter, request, signal);
      };
      return config;
    },
    throwRequestError,
    {
      synchronous: true,
      // Axios evaluates runWhen before it queues any asynchronous interceptors.
      runWhen: (config) => {
        const stored = readRequestBrowserSession();
        const session = getTabRequestSession(stored);
        if (!session && (stored || hasTabRequestBinding())) throw staleRequest();
        requests.set(config, {
          session,
          signal: getTabRequestSignal(),
          callerSignal: config.signal,
        });
        return true;
      },
    }
  );

  client.interceptors.response.use(
    (response) => {
      requireCurrentRequest(requireRequestContext(response.config));
      return response;
    },
    async (error: unknown) => {
      if (axios.isAxiosError(error) && error.config && error.code !== AxiosError.ERR_CANCELED) {
        const context = requireRequestContext(error.config);
        requireCurrentRequest(context);
        if (error.response?.status === 401) {
          const authorization = error.config.headers.get("Authorization");
          const token = typeof authorization === "string" ? authorization.slice(7) : null;
          const cleared = await expire(token, context.session).catch(() => null);
          const tab = getTabRequestSession();
          const endedByThisResponse =
            cleared && !readRequestBrowserSession() && (!tab || matchesSession(cleared, tab));
          if (!endedByThisResponse) requireCurrentRequest(context);
        }
      }
      throw error;
    }
  );

  return client;
};
