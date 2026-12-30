import type { LocalMediaParams } from "./call.types";
import * as callTransportModel from "./callTransport.model";
import { resetTransportSample } from "./callTransportStats.helpers";
import { buildRtcConfiguration } from "./iceConfig.helpers";
import { findScreenTransceiver } from "./peerConnection.helpers";
import * as peerStateModel from "./peerState.model";
import type { CallRole } from "./signaling.types";
import {
  createMediaStreamSafe,
  createPeerConnection,
  getSession,
  registerSession,
} from "./webrtc.helpers";
import type { PeerConnectionWiring } from "./webrtc.types";

// WebRTC callbacks fire outside any scope, as the rest of the call flow does.
export const wirePeerConnection =
  (
    callId: string,
    role: CallRole,
    onRemoteTrack: (track: MediaStreamTrack) => void,
    onScreen: (stream: MediaStream) => void
  ): PeerConnectionWiring =>
  (pc, remoteStream) => {
    pc.ontrack = (event) => {
      // A track replaced into a stream-less transceiver arrives with empty event.streams.
      const session = getSession(callId);
      if (session?.pc !== pc) return;
      const isScreen =
        event.track.kind === "video" && event.transceiver === findScreenTransceiver(pc);
      const stream = isScreen ? session.remoteScreenStream : remoteStream;
      if (stream.getTrackById(event.track.id)) return;
      stream.addTrack(event.track);
      if (isScreen) onScreen(stream);
      onRemoteTrack(event.track);
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        callTransportModel.signalQueued({
          role,
          message: { type: "webrtc_ice", callId, candidate: event.candidate.toJSON() },
        });
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "connected") resetTransportSample(pc);
      peerStateModel.connectionStateChanged({ callId, state: pc.connectionState });
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState !== "connected" && pc.iceConnectionState !== "completed") {
        resetTransportSample(pc);
      }
      peerStateModel.iceStateChanged({ callId, state: pc.iceConnectionState });
    };
  };

// Gives the call a connection unless it already has one.
export const attachPeerConnection = (
  { callId, role, iceServers, polite }: LocalMediaParams,
  wire: PeerConnectionWiring
): void => {
  if (getSession(callId)) return;
  const config = buildRtcConfiguration(iceServers);
  const pc = createPeerConnection(config);
  const remoteStream = createMediaStreamSafe();
  wire(pc, remoteStream);
  registerSession(callId, {
    pc,
    config,
    role,
    localStream: null,
    pendingRecoveryTracks: new Set(),
    remoteStream,
    cameraTrack: null,
    videoTransceiver: null,
    screenStream: null,
    remoteScreenStream: createMediaStreamSafe(),
    screenSharingSeparate: false,
    screenTransceiver: null,
    remoteDescriptionSet: false,
    pendingIce: [],
    polite,
    makingOffer: false,
    answeringOffer: null,
    queuedIncomingOffer: null,
    lastAnswer: null,
    retiredIncomingOfferIds: new Set<string>(),
    answerVideoSlots: null,
    applyingAnswer: false,
    offerPending: false,
    iceRestartRequested: false,
    rollingBackOffer: false,
    lastOffer: null,
    ignoreOffer: false,
  });
};
