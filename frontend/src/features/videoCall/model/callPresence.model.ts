import { combine, createEffect, createEvent, createStore, sample, scopeBind } from "effector";

import type { PeerPresenceState } from "../videoCall.types";
import * as callModel from "./call.model";
import { CALL_ROLES, DEFAULT_PEER_PRESENCE, NO_TRACK_MUTES } from "./callPresence.constants";
import {
  getBackgroundMediaCapability,
  isSameTrackMutes,
  primaryVideoSuspended,
  readInitialVisibility,
  readLocalTrackMutes,
  reportPresence,
  toSelfPresence,
  toShownPeerPresence,
  watchLocalTrackMutes,
  withVideoSuspensions,
} from "./callPresence.helpers";
import type { LocalPresenceStreams, LocalTrackMutes, PresenceReport } from "./callPresence.types";
import type { CallRole } from "./signaling.types";

export const $isVisible = createStore(readInitialVisibility());
export const $backgroundCapability = createStore(getBackgroundMediaCapability());
export const $localTrackMutes = createStore<LocalTrackMutes>(NO_TRACK_MUTES);
const $primaryTrackMutes = combine(
  $localTrackMutes.map(({ micMuted }) => micMuted),
  $localTrackMutes.map(({ cameraMuted }) => cameraMuted),
  (micMuted, cameraMuted) => ({ micMuted, cameraMuted })
);
export const $selfPresence = combine(
  { visible: $isVisible, capability: $backgroundCapability, mutes: $localTrackMutes },
  toSelfPresence
);
export const $peerPresence = createStore<PeerPresenceState>(DEFAULT_PEER_PRESENCE);
// The peer's media stopped flowing in an active call (set by mediaRecovery).
export const $mediaConnectionLost = createStore(false);
export const $shownPeerPresence = combine(
  $peerPresence,
  $mediaConnectionLost,
  callModel.$callPhase,
  toShownPeerPresence
);
// On entering or leaving a separate display, the last primary presence can still describe
// the previous source. The next actual report belongs to the current source, even if its flag
// has not changed. Legacy single-track clients retain their original presence semantics.
const $peerSeparateDisplay = callModel.$peerMediaState.map(
  (media) => media.screenSharing && media.screenSharingSeparate === true
);
const $hasCurrentPrimaryReport = createStore(true);
export const $primaryVideoSuspended = combine(
  callModel.$peerMediaState,
  $shownPeerPresence,
  $hasCurrentPrimaryReport,
  primaryVideoSuspended
);

export const visibilityChanged = createEvent<boolean>();
// The socket of the role is registered and carries call signals again.
export const transportReady = createEvent<CallRole>();
export const peerPresenceReceived = createEvent<PeerPresenceState>();
export const mediaConnectionChanged = createEvent<boolean>();
// The own microphone and camera tracks of the call, new ones after the system stopped the old.
export const localTracksChanged = createEvent<MediaStream>();
const localTrackMutesChanged = createEvent<LocalTrackMutes>();
const trackMuteChanged = createEvent();

export const reportPresenceFx = createEffect((report: PresenceReport) => reportPresence(report));

// Track callbacks read the current video source, even if a camera starts or stops sharing later.
const watchLocalTracksFx = createEffect(
  ({ local, screen }: LocalPresenceStreams): LocalTrackMutes => {
    const changed = scopeBind(trackMuteChanged, { safe: true });
    if (local) watchLocalTrackMutes(local, changed);
    if (screen) watchLocalTrackMutes(screen, changed);
    return readLocalTrackMutes(local, screen);
  }
);

sample({ clock: visibilityChanged, target: $isVisible });

sample({
  clock: callModel.localMediaAttached,
  fn: ({ localStream }) => localStream,
  target: localTracksChanged,
});
sample({
  clock: [localTracksChanged, callModel.$screenStream.updates, trackMuteChanged],
  source: { local: callModel.$localStream, screen: callModel.$screenStream },
  target: watchLocalTracksFx,
});
sample({ clock: watchLocalTracksFx.doneData, target: localTrackMutesChanged });
sample({
  clock: localTrackMutesChanged,
  source: $localTrackMutes,
  filter: (current, next) => !isSameTrackMutes(current, next),
  fn: (_, next) => next,
  target: $localTrackMutes,
});
sample({
  clock: callModel.callTerminated,
  fn: () => NO_TRACK_MUTES,
  target: localTrackMutesChanged,
});

sample({
  clock: [$isVisible.updates, $primaryTrackMutes.updates],
  source: $selfPresence,
  fn: ({ presence, audioSuspended, videoSuspended }): PresenceReport => ({
    presence,
    audioSuspended,
    videoSuspended,
    roles: CALL_ROLES,
  }),
  target: reportPresenceFx,
});
sample({
  clock: transportReady,
  source: $selfPresence,
  fn: ({ presence, audioSuspended, videoSuspended }, role): PresenceReport => ({
    presence,
    audioSuspended,
    videoSuspended,
    roles: [role],
  }),
  target: reportPresenceFx,
});

sample({
  clock: $selfPresence.updates,
  source: {
    media: callModel.$selfMediaState,
    ready: callModel.$localMediaReady,
    address: callModel.$callAddress,
    screen: callModel.$screenStream,
  },
  filter: ({ media, ready, address, screen }, presence) =>
    ready &&
    !!address &&
    media.screenSharing === Boolean(screen) &&
    screen?.getVideoTracks()[0]?.readyState !== "ended" &&
    (media.cameraSuspended !== presence.cameraSuspended ||
      media.screenSuspended !== presence.screenSuspended),
  fn: ({ media }, presence) => withVideoSuspensions(media, presence),
  target: callModel.selfMediaStateChanged,
});

sample({ clock: peerPresenceReceived, target: $peerPresence });
sample({ clock: $peerSeparateDisplay.updates, fn: () => false, target: $hasCurrentPrimaryReport });
sample({ clock: peerPresenceReceived, fn: () => true, target: $hasCurrentPrimaryReport });
sample({
  clock: [
    callModel.callStarted,
    callModel.incomingCallReceived,
    callModel.callRestored,
    callModel.callTerminated,
  ],
  fn: () => true,
  target: $hasCurrentPrimaryReport,
});
sample({
  clock: [callModel.callStarted, callModel.incomingCallReceived, callModel.callTerminated],
  fn: () => DEFAULT_PEER_PRESENCE,
  target: $peerPresence,
});

sample({ clock: mediaConnectionChanged, target: $mediaConnectionLost });
sample({ clock: callModel.callTerminated, fn: () => false, target: $mediaConnectionLost });
