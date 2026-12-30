import type { PresenceState } from "../videoCall.types";
import type { CallRole } from "./signaling.types";

// What keeps going while the app is in the background on this device (FR-033).
export type BackgroundMediaCapability = {
  audio: boolean;
  video: boolean;
};

export type PresenceFlags = {
  audioSuspended: boolean;
  videoSuspended: boolean;
  cameraSuspended?: boolean;
  screenSuspended?: boolean;
};

export type SelfPresence = PresenceFlags & {
  presence: PresenceState;
};

// `muted`: the system stopped feeding the microphone or the currently sent video.
export type LocalTrackMutes = {
  micMuted: boolean;
  cameraMuted: boolean;
  cameraTrackMuted?: boolean;
  screenTrackMuted?: boolean;
};
export type LocalPresenceStreams = { local: MediaStream | null; screen: MediaStream | null };

export type SelfPresenceSource = {
  visible: boolean;
  capability: BackgroundMediaCapability;
  mutes: LocalTrackMutes;
};

export type PresenceReport = Pick<
  SelfPresence,
  "presence" | "audioSuspended" | "videoSuspended"
> & {
  roles: readonly CallRole[];
};
