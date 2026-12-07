import { createEffect, merge, sample } from "effector";
import { interval } from "patronum";

import * as callModel from "./call.model";
import { TRANSPORT_SAMPLE_INTERVAL_MS } from "./callTransportStats.constants";
import { observeTransport } from "./callTransportStats.helpers";
import * as peerStateModel from "./peerState.model";
import { getSession } from "./webrtc.helpers";

const observeTransportFx = createEffect(observeTransport);

const connected = sample({
  clock: peerStateModel.connectionStateChanged,
  source: callModel.$callId,
  filter: (callId, change) =>
    callId === change.callId &&
    change.state === "connected" &&
    typeof getSession(change.callId)?.pc.getStats === "function",
  fn: (_, { callId }) => callId,
});

const { tick } = interval({
  timeout: TRANSPORT_SAMPLE_INTERVAL_MS,
  start: connected,
  stop: merge([callModel.callTerminated, callModel.callRestored]),
});

sample({ clock: connected, target: observeTransportFx });
sample({
  clock: tick,
  source: callModel.$callId,
  filter: (callId): callId is string => callId !== null,
  target: observeTransportFx,
});
