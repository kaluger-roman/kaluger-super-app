export type AudioSessionType = "auto" | "playback" | "play-and-record";

export type PeerAudioSync = {
  remote: MediaStream;
  current: MediaStream | null;
};

export type PeerAudioTarget = {
  element: HTMLAudioElement | null;
  stream: MediaStream | null;
};
