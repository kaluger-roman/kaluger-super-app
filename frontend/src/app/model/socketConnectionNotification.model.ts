import { combine, createEffect, createEvent, createStore, sample } from "effector";
import { delay } from "patronum";

import {
  callModel,
  callNotificationOpenModel,
  callResumeModel,
  callSyncNotificationModel,
} from "@features/videoCall";
import { isRecord } from "@shared";

import {
  canReconnectSocket,
  isTakenElsewhere,
  planStaleSocketReconnect,
} from "./socketConnection.helpers";
import type { SocketNotificationUnits, SocketReconnectCredentials } from "./socketConnection.types";
import { WS_NOTIFICATION_READY_TIMEOUT_MS } from "./webSocket.constants";

export const attachSocketNotification = ({
  role,
  getToken,
  openedForCall,
  openRequested,
  disconnect,
  tokenRenewed,
  tokenRenewedHere,
  currentClosed,
  connectFx,
  $isEnabled,
  $connection,
  $isConnected,
  $elsewhere,
}: SocketNotificationUnits) => {
  const $lastSocketToken = createStore<string | null>(null);
  const $notificationToken = createStore<string | null>(null);
  const $registrationAttempt = combine(
    $connection,
    $isConnected,
    $elsewhere,
    callSyncNotificationModel.$notificationReconnects,
    (connection, connected, elsewhere, reconnects) => {
      const attempt = reconnects[role];
      if (connection === null || connected || elsewhere === "call") return null;
      return attempt === "waiting" || attempt === "resuming" ? attempt : null;
    }
  );
  const $notificationHandshake = $registrationAttempt.map((attempt) => attempt === "waiting");
  // Open the socket again although it looks connected (it stopped answering): true to resume,
  // false for an explicit open.
  const reconnectRequested = createEvent<boolean>();
  // An automatic takeover must use the same credentials as the socket asked about the call.
  const checkReconnectCredentialsFx = createEffect(
    ({ resume, token }: SocketReconnectCredentials) =>
      resume || token === null || token !== getToken()
  );
  sample({
    clock: connectFx.doneData,
    fn: (socket) => (socket === null ? null : new URL(socket.url).searchParams.get("token")),
    target: $lastSocketToken,
  });
  sample({
    clock: callNotificationOpenModel.notificationAwaited,
    source: $lastSocketToken,
    fn: (token, { recipient }) => (recipient === null || recipient === role ? token : null),
    target: $notificationToken,
  });
  sample({ clock: disconnect, fn: () => null, target: $lastSocketToken });
  sample({
    clock: [tokenRenewed, tokenRenewedHere, disconnect],
    fn: () => ({ role, displaced: false, sessionChanged: true as const }),
    target: callSyncNotificationModel.notificationTransportUnavailable,
  });

  sample({
    clock: currentClosed,
    filter: isTakenElsewhere,
    fn: () => ({ role, displaced: true }),
    target: callSyncNotificationModel.notificationTransportUnavailable,
  });
  sample({
    clock: connectFx.finally,
    filter: (outcome) => outcome.status === "fail" || outcome.result === null,
    fn: () => ({ role, displaced: false }),
    target: callSyncNotificationModel.notificationTransportUnavailable,
  });

  const staleConnection = sample({
    clock: callResumeModel.transportStale,
    source: {
      pending: callNotificationOpenModel.$pendingNotificationCallId,
      recipient: callNotificationOpenModel.$pendingNotificationRecipient,
      notificationRoles: callSyncNotificationModel.$notificationPendingRoles,
      ambiguous: callSyncNotificationModel.$ambiguousNotification,
      reconnects: callSyncNotificationModel.$notificationReconnects,
      connected: $isConnected,
      callRole: callModel.$callRole,
    },
    filter: (_, staleRole) => staleRole === role,
    fn: (state) => planStaleSocketReconnect(state, role),
  });
  sample({
    clock: staleConnection,
    filter: ({ reconnect }) => reconnect,
    fn: ({ resume }) => resume,
    target: reconnectRequested,
  });
  sample({
    clock: staleConnection,
    filter: ({ startFallback }) => startFallback,
    fn: () => role,
    target: callSyncNotificationModel.notificationResumeStarted,
  });
  sample({
    clock: staleConnection,
    filter: ({ fallbackExpired }) => fallbackExpired,
    fn: () => ({ role, displaced: false }),
    target: callSyncNotificationModel.notificationTransportUnavailable,
  });
  sample({
    clock: callSyncNotificationModel.notificationReconnectRequested,
    filter: (requestedRole) => requestedRole === role,
    fn: () => false,
    target: reconnectRequested,
  });

  // A tapped notification can take over a ringing call from another device. Automatic resume
  // still leaves it there. Neither mode replaces a pending explicit handshake for the notification.
  sample({
    clock: reconnectRequested,
    source: $notificationToken,
    fn: (token, resume): SocketReconnectCredentials => ({ token, resume }),
    target: checkReconnectCredentialsFx,
  });
  const reconnectAccepted = sample({
    clock: checkReconnectCredentialsFx.doneData,
    source: {
      enabled: $isEnabled,
      elsewhere: $elsewhere,
      connection: $connection,
      notificationHandshake: $notificationHandshake,
    },
    filter: canReconnectSocket,
    fn: (_, resume) => resume,
  });
  // The tap may arrive after 4000 or while an automatic resume is still opening.
  const notificationOpen = sample({
    clock: openedForCall,
    source: {
      enabled: $isEnabled,
      connected: $isConnected,
      elsewhere: $elsewhere,
      handshake: $notificationHandshake,
    },
    filter: ({ enabled, connected, elsewhere, handshake }) =>
      enabled && !connected && elsewhere !== "call" && !handshake,
    fn: (_, message) =>
      isRecord(message) && typeof message.callId === "string" ? message.callId : null,
  });
  sample({
    clock: notificationOpen,
    source: callNotificationOpenModel.$pendingNotificationCallId,
    filter: (pending, opened) => pending !== null && pending === opened,
    fn: () => role,
    target: callSyncNotificationModel.notificationReconnectStarted,
  });
  sample({ clock: notificationOpen, fn: () => false, target: openRequested });
  sample({
    clock: reconnectAccepted,
    source: callNotificationOpenModel.$pendingNotificationCallId,
    filter: (pending, resume) => pending !== null && !resume,
    fn: () => role,
    target: callSyncNotificationModel.notificationReconnectStarted,
  });
  sample({ clock: reconnectAccepted, target: openRequested });

  // A socket can connect at the WebSocket level without receiving its registration message.
  const notificationHandshakeStarted = sample({
    clock: connectFx.doneData,
    source: $registrationAttempt,
    filter: (attempt, socket) => attempt !== null && socket !== null,
    fn: (_, socket) => socket,
  });
  const notificationHandshakeExpired = sample({
    clock: delay({
      source: notificationHandshakeStarted,
      timeout: WS_NOTIFICATION_READY_TIMEOUT_MS,
    }),
    source: { current: $connection, attempt: $registrationAttempt },
    filter: ({ current, attempt }, socket) => current === socket && attempt !== null,
    fn: ({ attempt }) => attempt,
  });
  sample({
    clock: notificationHandshakeExpired,
    filter: (attempt) => attempt === "waiting",
    fn: () => role,
    target: callSyncNotificationModel.notificationResumeStarted,
  });
  sample({
    clock: notificationHandshakeExpired,
    filter: (attempt) => attempt === "resuming",
    fn: () => ({ role, displaced: false }),
    target: callSyncNotificationModel.notificationTransportUnavailable,
  });
  sample({
    clock: notificationHandshakeExpired,
    source: { enabled: $isEnabled, elsewhere: $elsewhere },
    filter: ({ enabled, elsewhere }) => enabled && elsewhere !== "call",
    fn: () => true,
    target: openRequested,
  });

  return $notificationHandshake;
};
