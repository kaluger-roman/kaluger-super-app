import type { CallRole, InstalledTransport } from "./signaling.types";

export type WebRtcAdapter = {
  createPeerConnection: (config: RTCConfiguration) => RTCPeerConnection;
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  getDisplayMedia: () => Promise<MediaStream>;
  supportsDisplayMedia: () => boolean;
  createMediaStream: () => MediaStream;
};

export type CallSession = {
  pc: RTCPeerConnection;
  // Kept for rebuilding the connection after the peer restarted its own.
  config: RTCConfiguration;
  role: CallRole;
  localStream: MediaStream | null;
  pendingRecoveryTracks: Set<MediaStreamTrack>;
  remoteStream: MediaStream;
  cameraTrack: MediaStreamTrack | null;
  videoTransceiver: RTCRtpTransceiver | null;
  screenStream: MediaStream | null;
  screenTransceiver: RTCRtpTransceiver | null;
  screenSharingSeparate: boolean;
  remoteScreenStream: MediaStream;
  remoteDescriptionSet: boolean;
  pendingIce: RTCIceCandidateInit[];
  polite: boolean;
  makingOffer: boolean;
  answeringOffer: symbol | null;
  applyingAnswer: boolean;
  offerPending: boolean;
  iceRestartRequested: boolean;
  rollingBackOffer: boolean;
  lastOffer: {
    id: string;
    transport: InstalledTransport | undefined;
    restoresMedia: boolean;
    startingScreen: MediaStream | null;
  } | null;
  ignoreOffer: boolean;
};

// Puts the event handlers of the call on a (new) connection of the session.
export type PeerConnectionWiring = (pc: RTCPeerConnection, remoteStream: MediaStream) => void;

export type ScreenSelection = {
  callId: string;
  session: CallSession;
  stream: MediaStream;
  track: MediaStreamTrack;
};
