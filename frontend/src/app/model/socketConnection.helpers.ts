import { setCallTransport } from "@features/videoCall";
import type { CallRole } from "@features/videoCall";
import { getTabRequestSignal, isRecord, resolveWsUrl } from "@shared";

import type {
  SocketClosedPayload,
  SocketConnectionConfig,
  SocketControlMessage,
  SocketReconnectRequestState,
  StaleSocketRequestState,
} from "./socketConnection.types";
import {
  WS_CALL_ENDED_CLOSE_CODE,
  WS_HELD_ELSEWHERE_CLOSE_CODE,
  WS_HOLDER_GONE_CLOSE_CODE,
} from "./webSocket.constants";
import type { ElsewhereReason, WebSocketClose } from "./webSocket.types";

// One id per page load: the server lets a tab replace its own socket that still looks alive to it.
let tabId: string | null = null;
const socketSessions = new WeakMap<WebSocket, AbortSignal>();

const createTabId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const getTabId = (): string => {
  tabId ??= createTabId();
  return tabId;
};

export const buildSocketUrl = (path: string, token: string, resume: boolean): string => {
  const params = new URLSearchParams({ token, tab: getTabId() });
  if (resume) params.set("resume", "1");
  return `${resolveWsUrl(path)}?${params.toString()}`;
};

export const createSessionSocket = (url: string): WebSocket => {
  const socket = new WebSocket(url);
  socketSessions.set(socket, getTabRequestSignal());
  return socket;
};

export const isSocketSessionCurrent = (
  socket: WebSocket,
  { getToken }: SocketConnectionConfig
): boolean => socketSessions.get(socket)?.aborted === false && getToken() !== null;

export const attachSocketTransport = (socket: WebSocket, config: SocketConnectionConfig): void => {
  console.log(`${config.logLabel} connected`);
  setCallTransport(
    config.role,
    (message) => {
      // Sign-out still ends the existing call over the socket that already owns it.
      const endsCall =
        message.type === "call_cancel" ||
        message.type === "call_reject" ||
        message.type === "call_hangup";
      if (!endsCall && !isSocketSessionCurrent(socket, config)) throw new Error("Сессия изменена.");
      socket.send(JSON.stringify(message));
    },
    socket
  );
};

// undefined when the message is not JSON (logged and dropped).
export const parseSocketMessage = (raw: unknown, logLabel: string): unknown => {
  try {
    return typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch (error) {
    console.error(`${logLabel} message parsing error:`, error);
    return undefined;
  }
};

export const toControlMessage = (data: unknown): SocketControlMessage | null => {
  if (!isRecord(data)) return null;
  if (data.type === "connection_ready") return "ready";
  if (data.type === "connection_waiting") return "waiting";
  return null;
};

// Another tab or device took the connection, or the server refused to give it back to this tab.
export const isTakenElsewhere = ({ code }: SocketClosedPayload): boolean =>
  code === WS_HELD_ELSEWHERE_CLOSE_CODE;

// A tab that waited for a call elsewhere is not the holder: when its socket drops it does not
// race the holder for the connection, and after the call ended it keeps waiting until the
// retry is answered, so the banner does not blink empty.
export const toSocketClose = (
  { code, token }: SocketClosedPayload,
  revokedCloseCodes: ReadonlySet<number>,
  previous: ElsewhereReason | null
): WebSocketClose => {
  const isRevoked = revokedCloseCodes.has(code);
  const holderGone = code === WS_HOLDER_GONE_CLOSE_CODE;
  const callEnded = code === WS_CALL_ENDED_CLOSE_CODE || holderGone;
  let elsewhere: ElsewhereReason | null = null;
  if (code === WS_HELD_ELSEWHERE_CLOSE_CODE) elsewhere = "tab";
  else if (previous === "call" && !isRevoked) elsewhere = callEnded ? "call" : "tab";
  return { revokedToken: isRevoked ? token : null, elsewhere, callEnded, holderGone };
};

export const canReconnectSocket = (
  { enabled, elsewhere, connection, notificationHandshake }: SocketReconnectRequestState,
  resume: boolean
): boolean =>
  enabled &&
  !notificationHandshake &&
  (elsewhere === null || (!resume && elsewhere === "tab" && connection === null));

export const planStaleSocketReconnect = (
  {
    pending,
    recipient,
    notificationRoles,
    ambiguous,
    reconnects,
    connected,
    callRole,
  }: StaleSocketRequestState,
  role: CallRole
) => {
  const attempt = reconnects[role];
  const onlyCandidate = notificationRoles.length === 1 && notificationRoles.includes(role);
  const opensForNotification =
    pending !== null && (recipient === role || (recipient === null && !ambiguous && onlyCandidate));
  return {
    reconnect: attempt === undefined || connected || callRole === role,
    resume: !opensForNotification || attempt !== undefined,
    startFallback: connected && attempt === "waiting",
    fallbackExpired: connected && attempt === "resuming",
  };
};
