import { combine, createEvent, createStore, sample } from "effector";
import { interval } from "patronum";

import type { CallMediaState } from "../videoCall.types";
import {
  CALL_DURATION_TICK_MS,
  DEFAULT_PEER_MEDIA_STATE,
  DEFAULT_SELF_MEDIA_STATE,
} from "./call.constants";
import { toCallerRole, toOutgoingPeer } from "./call.helpers";
import type {
  CallAddress,
  CallPeer,
  CallPhase,
  CanceledNotice,
  CallSignalTarget,
  IcePayload,
  IncomingCall,
  LocalStreams,
  RestoredCall,
  SdpPayload,
  StartCallParams,
  TerminatedCall,
} from "./call.types";
import { toRestoredIncoming, toRestoredOutgoingPeer, toRestoredPhase } from "./callRestore.helpers";
import type { CallEndReason, CallRole, IceServerPayload, ReceivedSignal } from "./signaling.types";

export const $callPhase = createStore<CallPhase>("idle");
export const $callId = createStore<string | null>(null);
export const $callRole = createStore<CallRole | null>(null);
export const $inviteId = createStore<string | null>(null);
export const $incomingCall = createStore<IncomingCall | null>(null);
export const $outgoingCallPeer = createStore<CallPeer | null>(null);
export const $selfMediaState = createStore<CallMediaState>(DEFAULT_SELF_MEDIA_STATE);
export const $peerMediaState = createStore<CallMediaState>(DEFAULT_PEER_MEDIA_STATE);
export const $peerMediaReceived = createStore(false);
export const $callDurationSeconds = createStore(0);
export const $iceServers = createStore<IceServerPayload[]>([]);
export const $localStream = createStore<MediaStream | null>(null);
export const $screenStream = createStore<MediaStream | null>(null);
export const $remoteScreenStream = createStore<MediaStream | null>(null);
export const $remoteStream = createStore<MediaStream | null>(null);
export const $screenShareError = createStore<string | null>(null);
export const $screenShareSupported = createStore(false);
export const $callsUnavailableText = createStore<string | null>(null);
export const $isConnecting = $callPhase.map((phase) => phase === "connecting");
// Mic, camera and screen share can be switched only once the own tracks exist.
export const $localMediaReady = $localStream.map(Boolean);
// Where the current call's signals go: its id and the socket role it lives on.
export const $callAddress = combine($callId, $callRole, (callId, role): CallAddress | null =>
  callId && role ? { callId, role } : null
);
// While sharing, the own tile previews the shared screen instead of the camera.
export const $localTileStream = combine(
  $screenStream,
  $localStream,
  (screen, local) => screen ?? local
);
export const $activePeerName = combine(
  $outgoingCallPeer,
  $incomingCall,
  (outgoing, incoming) => outgoing?.name ?? incoming?.callerName ?? ""
);

export const signalReceived = createEvent<ReceivedSignal>();
export const callStarted = createEvent<StartCallParams>();
export const inviteSent = createEvent<string>();
export const callRinging = createEvent<string>();
export const incomingCallReceived = createEvent<IncomingCall>();
export const iceServersReceived = createEvent<IceServerPayload[]>();
export const callAcceptedReceived = createEvent<CallSignalTarget>();
export const offerReceived = createEvent<SdpPayload>();
export const answerReceived = createEvent<SdpPayload>();
export const iceReceived = createEvent<IcePayload>();
export const incomingWhileBusy = createEvent<CallAddress>();
export const staleRingingReceived = createEvent<CallAddress>();
export const staleAcceptReceived = createEvent<CallAddress>();
export const acceptCall = createEvent();
export const rejectCall = createEvent();
export const cancelCall = createEvent();
export const hangUp = createEvent();
export const callConnected = createEvent();
export const callEnded = createEvent<CallEndReason>();

export const toggleMic = createEvent();
export const toggleCamera = createEvent();
export const toggleScreenShare = createEvent();
export const selfMediaStateChanged = createEvent<CallMediaState>();
export const peerMediaStateChanged = createEvent<CallMediaState>();
export const screenShareSupportChecked = createEvent<boolean>();
export const callsUnavailableChanged = createEvent<string | null>();
export const localMediaAttached = createEvent<LocalStreams>();
export const screenStreamChanged = createEvent<MediaStream | null>();

export const unavailableReceived = createEvent<CallRole | null>();
export const busyReceived = createEvent();
export const noAnswerReceived = createEvent();
export const rejectedReceived = createEvent();
export const canceledReceived = createEvent<CanceledNotice>();
export const callErrorReceived = createEvent<string>();
export const callFailed = createEvent<string>();
export const mediaAcquisitionFailed = createEvent();
export const transportDisconnected = createEvent<CallRole>();
// The call ended without this page (the server no longer has it, or another window took it): it
// is dropped here without telling anyone.
export const callEndedLocally = createEvent();
export const callTerminated = createEvent<TerminatedCall>();
// The server still holds a call this page did not have (a reload, another window, a lost socket).
export const callRestored = createEvent<RestoredCall>();

sample({ clock: callStarted, fn: (): CallPhase => "outgoing", target: $callPhase });
sample({ clock: callStarted, fn: toCallerRole, target: $callRole });
sample({ clock: callStarted, fn: toOutgoingPeer, target: $outgoingCallPeer });
sample({ clock: inviteSent, target: $inviteId });

sample({ clock: callRinging, target: $callId });
sample({ clock: iceServersReceived, target: $iceServers });
sample({
  clock: callAcceptedReceived,
  fn: ({ iceServers }) => iceServers,
  target: $iceServers,
});
sample({ clock: callAcceptedReceived, fn: (): CallPhase => "connecting", target: $callPhase });

sample({ clock: incomingCallReceived, fn: (): CallPhase => "incoming", target: $callPhase });
sample({ clock: incomingCallReceived, target: $incomingCall });
sample({ clock: incomingCallReceived, fn: () => null, target: $outgoingCallPeer });
sample({ clock: incomingCallReceived, fn: ({ callId }) => callId, target: $callId });
sample({ clock: incomingCallReceived, fn: ({ role }) => role, target: $callRole });
sample({
  clock: [callStarted, incomingCallReceived, callRestored, callTerminated],
  fn: () => DEFAULT_SELF_MEDIA_STATE,
  target: $selfMediaState,
});
sample({
  clock: [callStarted, incomingCallReceived, callRestored, callTerminated],
  fn: () => DEFAULT_PEER_MEDIA_STATE,
  target: $peerMediaState,
});
sample({
  clock: [callStarted, incomingCallReceived, callRestored, callTerminated],
  fn: () => false,
  target: $peerMediaReceived,
});

sample({ clock: callRestored, fn: toRestoredPhase, target: $callPhase });
sample({ clock: callRestored, fn: ({ snapshot }) => snapshot.callId, target: $callId });
sample({ clock: callRestored, fn: ({ role }) => role, target: $callRole });
sample({ clock: callRestored, fn: toRestoredIncoming, target: $incomingCall });
sample({ clock: callRestored, fn: toRestoredOutgoingPeer, target: $outgoingCallPeer });
sample({ clock: callRestored, fn: ({ snapshot }) => snapshot.iceServers, target: $iceServers });
sample({ clock: callRestored, fn: (call) => call.elapsedSeconds, target: $callDurationSeconds });

sample({ clock: acceptCall, fn: (): CallPhase => "connecting", target: $callPhase });
sample({ clock: callConnected, fn: (): CallPhase => "active", target: $callPhase });

sample({ clock: selfMediaStateChanged, target: $selfMediaState });
sample({ clock: peerMediaStateChanged, target: $peerMediaState });
sample({ clock: peerMediaStateChanged, fn: () => true, target: $peerMediaReceived });
sample({ clock: screenShareSupportChecked, target: $screenShareSupported });
sample({ clock: callsUnavailableChanged, target: $callsUnavailableText });
sample({ clock: localMediaAttached, fn: ({ localStream }) => localStream, target: $localStream });
sample({
  clock: localMediaAttached,
  fn: ({ remoteStream }) => remoteStream,
  target: $remoteStream,
});
sample({ clock: screenStreamChanged, target: $screenStream });

sample({ clock: callTerminated, fn: (): CallPhase => "idle", target: $callPhase });
sample({ clock: callTerminated, fn: () => 0, target: $callDurationSeconds });
sample({ clock: callTerminated, fn: () => null, target: $incomingCall });
sample({ clock: callTerminated, fn: () => null, target: $outgoingCallPeer });
sample({ clock: callTerminated, fn: () => null, target: $inviteId });
sample({
  clock: callTerminated,
  fn: () => null,
  target: [$callId, $callRole, $localStream, $screenStream, $remoteStream, $remoteScreenStream],
});
sample({ clock: callTerminated, fn: (): IceServerPayload[] => [], target: $iceServers });

const { tick } = interval({
  timeout: CALL_DURATION_TICK_MS,
  start: callConnected,
  stop: callTerminated,
});

sample({
  clock: tick,
  source: $callDurationSeconds,
  fn: (seconds) => seconds + 1,
  target: $callDurationSeconds,
});
