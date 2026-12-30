import type { CallMediaState } from "../videoCall.types";
import type { CallAddress, CallPhase } from "./call.types";
import type { CallDevice } from "./trackRecovery.types";

export type CallPictureInPictureParticipant = {
  name: string;
  isSelf: boolean;
  media: CallMediaState;
  // The chosen video source can exist without producing usable frames.
  videoTrack: MediaStreamTrack | null;
  stream: MediaStream | null;
  videoKind: "camera" | "screen" | "placeholder";
  mirrorCamera: boolean;
  videoStatus: string | null;
  audioStatus: string | null;
  audioActive: boolean;
  cameraActive: boolean;
};

export type CallPictureInPictureMediaSources = {
  address: CallAddress | null;
  phase: CallPhase;
  local: MediaStream | null;
  localTile: MediaStream | null;
  screen: MediaStream | null;
  remote: MediaStream | null;
  remoteScreen: MediaStream | null;
};

export type CallTrackReading = {
  track: MediaStreamTrack | null;
  available: boolean;
  active: boolean;
  hasBeenActive: boolean;
};

export type CallVideoReading = CallTrackReading & { stream: MediaStream | null };

export type CallPictureInPictureMediaObservation = {
  sources: CallPictureInPictureMediaSources;
  tracks: MediaStreamTrack[];
  observedTracks: MediaStreamTrack[];
  localCamera: CallVideoReading;
  localAudio: CallTrackReading;
  localVideo: CallVideoReading;
  peerVideo: CallVideoReading;
  peerScreen: CallVideoReading;
  peerAudio: CallTrackReading;
  subscription: { dispose: () => void };
};

export type CallPictureInPictureMediaRefresh = {
  sources: CallPictureInPictureMediaSources;
  previous: CallPictureInPictureMediaObservation | null;
};

export type ParticipantMediaSource = {
  name: string;
  isSelf: boolean;
  media: CallMediaState;
  phase: CallPhase;
  sharing: boolean;
  video: CallVideoReading | null;
  camera: CallTrackReading | null;
  audio: CallTrackReading | null;
  videoInterruption: string | null;
  audioInterruption: string | null;
  cameraSuspended: boolean;
};

export type CallMediaErrors = Record<CallDevice, "busy" | "failed" | null>;
