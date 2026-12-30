import { combine, createEffect, createEvent, createStore, sample, scopeBind } from "effector";

import * as callModel from "./call.model";
import {
  hasSameMediaCall,
  isAcceptedCall,
  readObservation,
} from "./callPictureInPictureMedia.helpers";
import type {
  CallPictureInPictureMediaObservation,
  CallPictureInPictureMediaRefresh,
} from "./callPictureInPictureMedia.types";
import { primaryVideoSuspended } from "./callPresence.helpers";
import * as callPresenceModel from "./callPresence.model";
import * as mediaControlsModel from "./mediaControls.model";
import * as peerSessionModel from "./peerSession.model";

const $sources = combine({
  address: callModel.$callAddress,
  phase: callModel.$callPhase,
  local: callModel.$localStream,
  localTile: callModel.$localTileStream,
  screen: callModel.$screenStream,
  remote: callModel.$remoteStream,
  remoteScreen: callModel.$remoteScreenStream,
});
const $observed = createStore<CallPictureInPictureMediaObservation | null>(null);
// An old observation may still be read during a transition to a new source.
const $currentMedia = combine($sources, $observed, (sources, observed) =>
  observed && isAcceptedCall(sources) && hasSameMediaCall(sources, observed.sources)
    ? observed
    : null
);

// A source replacement on one participant must never interrupt the other's still-current tile.
export const $peerObservation = combine($sources, $currentMedia, (sources, observed) =>
  observed && sources.remote === observed.sources.remote ? observed : null
);
export const $selfObservation = combine($sources, $currentMedia, (sources, observed) =>
  observed &&
  sources.local === observed.sources.local &&
  sources.localTile === observed.sources.localTile
    ? observed
    : null
);

export const $peerVideoUnavailable = combine(
  {
    media: callModel.$peerMediaState,
    phase: callModel.$callPhase,
    presence: callPresenceModel.$shownPeerPresence,
    observed: $peerObservation,
  },
  ({ media, phase, presence, observed }) => {
    const primary =
      media.screenSharing && media.screenSharingSeparate
        ? observed?.peerScreen
        : observed?.peerVideo;
    const selected = media.screenSharing || (media.cameraOn && media.cameraAvailable);
    const reported = presence.presence === "on_screen" && primaryVideoSuspended(media, presence);
    const trackUnavailable = Boolean(
      primary && (phase === "active" || primary.hasBeenActive) && !primary.active
    );
    return (
      (phase === "active" || phase === "connecting") && selected && (reported || trackUnavailable)
    );
  }
);

export const $peerAudioUnavailable = combine(
  {
    media: callModel.$peerMediaState,
    phase: callModel.$callPhase,
    presence: callPresenceModel.$shownPeerPresence,
    observed: $peerObservation,
  },
  ({ media, phase, presence, observed }) => {
    const reported = presence.presence === "on_screen" && presence.audioSuspended;
    const trackUnavailable = Boolean(
      observed &&
      (phase === "active" || observed.peerAudio.hasBeenActive) &&
      !observed.peerAudio.active
    );
    return (
      (phase === "active" || phase === "connecting") &&
      media.micOn &&
      (reported || trackUnavailable)
    );
  }
);

const trackChanged = createEvent<CallPictureInPictureMediaObservation["subscription"]>();

const refreshMediaFx = createEffect(({ sources, previous }: CallPictureInPictureMediaRefresh) => {
  // Each listener calls back into the scope of its own call session.
  const changed = scopeBind(trackChanged, { safe: true });
  return readObservation(sources, previous, changed);
});

const currentTrackChanged = sample({
  clock: trackChanged,
  source: $observed,
  filter: (observed, subscription) => observed?.subscription === subscription,
});
const localTracksChanged = sample({
  clock: callPresenceModel.localTracksChanged,
  source: callModel.$localStream,
  filter: (current, changed) => current === changed,
});
const remoteTrackAdded = sample({
  clock: peerSessionModel.remoteTrackAdded,
  source: $sources,
  filter: ({ remote, remoteScreen }, track) =>
    Boolean(remote?.getTracks().includes(track) || remoteScreen?.getTracks().includes(track)),
});
// addTrack/removeTrack called by the WebRTC models do not have to cause native stream events.
// Listen to the acknowledged model mutations too, including a camera added after an audio-only start.
sample({
  clock: [
    $sources.updates,
    callModel.localMediaAttached,
    remoteTrackAdded,
    peerSessionModel.remoteStreamReplaced,
    localTracksChanged,
    mediaControlsModel.mediaToggled,
    currentTrackChanged,
    callPresenceModel.visibilityChanged,
  ],
  source: { sources: $sources, previous: $observed },
  target: refreshMediaFx,
});
sample({ clock: refreshMediaFx.doneData, target: $observed });
