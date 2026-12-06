import { createEvent, sample } from "effector";

import { lessonModel } from "@entities/lesson";
import { callNotificationOpenModel } from "@features/videoCall";
import { browserSessionModel } from "@shared";

import * as appInitModel from "./appInit.model";
import * as socketConnectionModel from "./socketConnection.model";
import { WS_RECONNECT_DELAY_MS, WS_REVOKED_CLOSE_CODES } from "./webSocket.constants";
import { dispatchTutorMessage, resumeTutorSession } from "./webSocket.helpers";
import type { LessonStatusUpdate } from "./webSocket.types";

export const handleLessonStatusUpdate = createEvent<LessonStatusUpdate>();
const connection = socketConnectionModel.createSocketConnection({
  path: "/ws",
  role: "tutor",
  getToken: () => browserSessionModel.getTabSessionToken("tutor"),
  dispatch: (data) => dispatchTutorMessage(data, handleLessonStatusUpdate),
  reconnectDelayMs: WS_RECONNECT_DELAY_MS,
  resumed: appInitModel.appResumed,
  online: appInitModel.wentOnline,
  openedForCall: sample({
    clock: callNotificationOpenModel.notificationOpenedInApp,
    source: callNotificationOpenModel.$hasTwoCallSessions,
    filter: (hasBoth, { recipient }) => recipient === "tutor" || (recipient === null && !hasBoth),
    fn: (_, notification) => notification,
  }),
  logLabel: "WebSocket",
  revokedCloseCodes: WS_REVOKED_CLOSE_CODES,
  canResume: resumeTutorSession,
});

export const connectWebSocket = connection.connect;
export const disconnectWebSocket = connection.disconnect;
export const webSocketClosed = connection.closed;
export const connectWebSocketFx = connection.connectFx;

export const $webSocketConnection = connection.$connection;
export const $isWebSocketConnected = connection.$isConnected;
export const $isWebSocketEnabled = connection.$isEnabled;
// Another tab or device of the same tutor holds the connection; this tab waits to be taken back.
export const $elsewhere = connection.$elsewhere;

sample({
  clock: browserSessionModel.tokenRenewedElsewhere,
  filter: (role) => role === "tutor",
  fn: () => undefined,
  target: connection.tokenRenewed,
});
sample({
  clock: browserSessionModel.tutorTokenRenewed,
  fn: () => undefined,
  target: connection.tokenRenewedHere,
});

// The server already saved the status; refetch the lesson instead of writing it back.
sample({
  clock: handleLessonStatusUpdate,
  fn: ({ lessonId }) => lessonId,
  target: lessonModel.syncLessonFx,
});
