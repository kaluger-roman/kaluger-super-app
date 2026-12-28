import {
  PEER_AUDIO_UNAVAILABLE_TEXT,
  RECONNECTING_TEXT,
  STUDENT_MIC_SUSPENDED_TEXT,
  STUDENT_MINIMIZED_TEXT,
} from "../videoCall.constants";
import type { CallMediaState, PeerPresenceState, TileInterruption } from "../videoCall.types";
import type { CallRole } from "./signaling.types";

// `viewerRole` is the own role: only a tutor learns that the student left the app (FR-032).
// A peer whose video keeps going in the background is not interrupted at all (FR-033).
export const getPeerInterruption = (
  viewerRole: CallRole | null,
  { presence, videoSuspended }: PeerPresenceState,
  videoUnavailable = false
): TileInterruption | null => {
  if (presence === "disconnected") return { kind: "reconnecting", label: RECONNECTING_TEXT };
  if (presence === "background" && videoSuspended)
    return viewerRole === "tutor"
      ? { kind: "minimized", label: STUDENT_MINIMIZED_TEXT }
      : { kind: "reconnecting", label: RECONNECTING_TEXT };
  return videoUnavailable ? { kind: "reconnecting", label: RECONNECTING_TEXT } : null;
};

export const getPeerAudioNotice = (
  viewerRole: CallRole | null,
  { presence, audioSuspended }: PeerPresenceState,
  audioUnavailable = false
): string | null => {
  if (presence === "background" && audioSuspended)
    return viewerRole === "tutor" ? STUDENT_MIC_SUSPENDED_TEXT : PEER_AUDIO_UNAVAILABLE_TEXT;
  return audioUnavailable ? PEER_AUDIO_UNAVAILABLE_TEXT : null;
};

// A frozen last frame would pass for a live peer, so an interrupted peer is shown without video.
export const toShownPeerMedia = (
  media: CallMediaState,
  interruption: TileInterruption | null
): CallMediaState => (interruption ? { ...media, cameraOn: false, screenSharing: false } : media);
