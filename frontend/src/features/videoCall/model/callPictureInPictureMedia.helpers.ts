import {
  CONNECTING_TEXT,
  PEER_AUDIO_UNAVAILABLE_TEXT,
  RECONNECTING_TEXT,
} from "../videoCall.constants";
import { shouldMirrorCamera } from "../videoCall.helpers";
import type {
  CallMediaErrors,
  CallPictureInPictureMediaObservation,
  CallPictureInPictureMediaSources,
  CallPictureInPictureParticipant,
  CallTrackReading,
  CallVideoReading,
  ParticipantMediaSource,
} from "./callPictureInPictureMedia.types";
import { PIP_MEDIA_DEVICES } from "./callPictureInPictureState.constants";
import { getDeviceBusyText, getDeviceFailedText } from "./trackRecovery.helpers";
import type { TrackRecoveryResult } from "./trackRecovery.types";
import { createMediaStreamSafe } from "./webrtc.helpers";

export const hasSameMediaCall = (
  previous: CallPictureInPictureMediaSources,
  next: CallPictureInPictureMediaSources
): boolean =>
  previous.address !== null &&
  previous.address.callId === next.address?.callId &&
  previous.address.role === next.address?.role;

const sameMediaSources = (
  previous: CallPictureInPictureMediaSources,
  next: CallPictureInPictureMediaSources
): boolean =>
  hasSameMediaCall(previous, next) &&
  previous.local === next.local &&
  previous.localTile === next.localTile &&
  previous.screen === next.screen &&
  previous.remote === next.remote &&
  previous.remoteScreen === next.remoteScreen;

const getStreams = (sources: CallPictureInPictureMediaSources): MediaStream[] =>
  Array.from(
    new Set(
      [
        sources.local,
        sources.localTile,
        sources.screen,
        sources.remote,
        sources.remoteScreen,
      ].filter((stream): stream is MediaStream => stream !== null)
    )
  );

const getTracks = (streams: MediaStream[]): MediaStreamTrack[] =>
  Array.from(new Set(streams.flatMap((stream) => stream.getTracks())));

const sameTracks = (previous: MediaStreamTrack[], next: MediaStreamTrack[]): boolean =>
  previous.length === next.length && next.every((track) => previous.includes(track));

// A new remote video may arrive in the same stream before the old track is removed. Select the
// new object and keep it through subsequent refreshes, regardless of the ordering of getTracks().
const selectTrack = (
  tracks: MediaStreamTrack[],
  previous: CallTrackReading | undefined,
  knownTracks: MediaStreamTrack[]
): MediaStreamTrack | null =>
  tracks.find((track) => !knownTracks.includes(track)) ??
  tracks.find((track) => track === previous?.track) ??
  tracks[tracks.length - 1] ??
  null;

const readTrack = (
  track: MediaStreamTrack | null,
  previous: CallTrackReading | undefined
): CallTrackReading => {
  const available = Boolean(track && track.readyState === "live" && !track.muted);
  const active = available && Boolean(track?.enabled);
  return { track, available, active, hasBeenActive: active || Boolean(previous?.hasBeenActive) };
};

const readVideo = (
  track: MediaStreamTrack | null,
  previous: CallVideoReading | undefined
): CallVideoReading => {
  const current = readTrack(track, previous);
  if (!track) return { ...current, stream: null };
  if (track === previous?.track && previous.stream) return { ...current, stream: previous.stream };
  // The stream originally assigned to a media element may never start playing if its track was
  // attached afterwards. Create a track-only presentation stream for each new source identity.
  const stream = createMediaStreamSafe();
  stream.addTrack(track);
  return { ...current, stream };
};

export const isAcceptedCall = ({ address, phase }: CallPictureInPictureMediaSources): boolean =>
  address !== null && (phase === "connecting" || phase === "active");

export const readObservation = (
  sources: CallPictureInPictureMediaSources,
  previous: CallPictureInPictureMediaObservation | null,
  onChange: (subscription: CallPictureInPictureMediaObservation["subscription"]) => void
): CallPictureInPictureMediaObservation | null => {
  if (!isAcceptedCall(sources)) {
    previous?.subscription.dispose();
    return null;
  }
  const currentCall = previous && hasSameMediaCall(previous.sources, sources) ? previous : null;
  const streams = getStreams(sources);
  const tracks = getTracks(streams);
  const knownTracks = currentCall?.tracks ?? [];
  const localCamera = readVideo(
    selectTrack(sources.local?.getVideoTracks() ?? [], currentCall?.localCamera, knownTracks),
    currentCall?.localCamera
  );
  const localAudio = readTrack(
    selectTrack(sources.local?.getAudioTracks() ?? [], currentCall?.localAudio, knownTracks),
    currentCall?.localAudio
  );
  const localVideo =
    sources.localTile === sources.local
      ? localCamera
      : readVideo(
          selectTrack(
            sources.localTile?.getVideoTracks() ?? [],
            currentCall?.localVideo,
            knownTracks
          ),
          currentCall?.localVideo
        );
  const peerVideo = readVideo(
    selectTrack(sources.remote?.getVideoTracks() ?? [], currentCall?.peerVideo, knownTracks),
    currentCall?.peerVideo
  );
  const peerScreen = readVideo(
    selectTrack(sources.remoteScreen?.getVideoTracks() ?? [], currentCall?.peerScreen, knownTracks),
    currentCall?.peerScreen
  );
  const peerAudio = readTrack(
    selectTrack(sources.remote?.getAudioTracks() ?? [], currentCall?.peerAudio, knownTracks),
    currentCall?.peerAudio
  );
  const observedTracks = Array.from(
    new Set(
      [
        localCamera.track,
        localAudio.track,
        localVideo.track,
        peerVideo.track,
        peerScreen.track,
        peerAudio.track,
      ].filter((track): track is MediaStreamTrack => track !== null)
    )
  );
  const sameSubscription =
    currentCall &&
    sameMediaSources(currentCall.sources, sources) &&
    sameTracks(currentCall.observedTracks, observedTracks);
  let subscription: CallPictureInPictureMediaObservation["subscription"];
  if (sameSubscription) {
    subscription = currentCall.subscription;
  } else {
    previous?.subscription.dispose();
    subscription = subscribeMediaChanges(streams, observedTracks, onChange);
  }
  return {
    sources,
    tracks,
    observedTracks,
    subscription,
    localCamera,
    localAudio,
    localVideo,
    peerVideo,
    peerScreen,
    peerAudio,
  };
};

const subscribeMediaChanges = (
  streams: MediaStream[],
  tracks: MediaStreamTrack[],
  onChange: (subscription: CallPictureInPictureMediaObservation["subscription"]) => void
): CallPictureInPictureMediaObservation["subscription"] => {
  const streamEvents = ["addtrack", "removetrack"];
  const trackEvents = ["mute", "unmute", "ended"];
  let disposed = false;
  const changed = () => {
    if (!disposed) onChange(subscription);
  };
  const subscription = {
    dispose: () => {
      disposed = true;
      streams.forEach((stream) =>
        streamEvents.forEach((event) => stream.removeEventListener(event, changed))
      );
      tracks.forEach((track) =>
        trackEvents.forEach((event) => track.removeEventListener(event, changed))
      );
    },
  };
  streams.forEach((stream) =>
    streamEvents.forEach((event) => stream.addEventListener(event, changed))
  );
  tracks.forEach((track) => trackEvents.forEach((event) => track.addEventListener(event, changed)));
  return subscription;
};

export const toParticipant = ({
  name,
  isSelf,
  media,
  phase,
  sharing,
  video,
  camera,
  audio,
  videoInterruption,
  audioInterruption,
  cameraSuspended,
}: ParticipantMediaSource): CallPictureInPictureParticipant => {
  const cameraSelected = media.cameraOn && media.cameraAvailable;
  const videoSelected = sharing || cameraSelected;
  const showVideo = videoSelected && Boolean(video?.active) && !videoInterruption;
  const audioActive = media.micOn && Boolean(audio?.active) && !audioInterruption;
  const cameraActive = cameraSelected && Boolean(camera?.active) && !cameraSuspended;
  const unavailableVideo = isSelf
    ? sharing
      ? "Демонстрация экрана временно недоступна"
      : "Камера временно недоступна"
    : RECONNECTING_TEXT;
  const videoStatus =
    videoInterruption ??
    (videoSelected && !showVideo
      ? phase === "connecting" && !video?.hasBeenActive
        ? CONNECTING_TEXT
        : unavailableVideo
      : null);
  // The shared peer notice takes precedence over the manual mute badge in the background,
  // including when the peer turned their microphone off before leaving (feature 039).
  const reportedAudioStatus = isSelf && !media.micOn ? null : audioInterruption;
  const audioStatus =
    reportedAudioStatus ??
    (media.micOn && !audioActive
      ? phase === "connecting" && !audio?.hasBeenActive
        ? CONNECTING_TEXT
        : isSelf
          ? "Микрофон временно недоступен"
          : PEER_AUDIO_UNAVAILABLE_TEXT
      : null);
  return {
    name,
    isSelf,
    media,
    videoTrack: video?.track ?? null,
    stream: showVideo ? (video?.stream ?? null) : null,
    videoKind: showVideo ? (sharing ? "screen" : "camera") : "placeholder",
    mirrorCamera: shouldMirrorCamera(isSelf, sharing, video?.track ?? null),
    videoStatus,
    audioStatus,
    audioActive,
    cameraActive,
  };
};

export const toMediaErrorText = (errors: CallMediaErrors): string | null => {
  const busy = PIP_MEDIA_DEVICES.filter((device) => errors[device] === "busy");
  const failed = PIP_MEDIA_DEVICES.filter((device) => errors[device] === "failed");
  const messages = [
    busy.length > 0 ? getDeviceBusyText(busy) : null,
    failed.length > 0 ? getDeviceFailedText(failed) : null,
  ].filter(Boolean);
  return messages.length > 0 ? messages.join(". ") : null;
};

export const toRecoveryErrors = (
  errors: CallMediaErrors,
  { busy, failed }: TrackRecoveryResult
): CallMediaErrors => ({
  mic: busy.includes("mic") ? "busy" : failed.includes("mic") ? "failed" : errors.mic,
  camera: busy.includes("camera") ? "busy" : failed.includes("camera") ? "failed" : errors.camera,
});
