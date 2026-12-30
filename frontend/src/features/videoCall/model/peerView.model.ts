import { combine } from "effector";

import * as callModel from "./call.model";
import * as callMediaObservationModel from "./callMediaObservation.model";
import { primaryVideoSuspended } from "./callPresence.helpers";
import * as callPresenceModel from "./callPresence.model";
import { getPeerAudioNotice, getPeerInterruption, toShownPeerMedia } from "./peerView.helpers";

// What the call screen tells about the peer depends on the own role (FR-032).
export const $peerInterruption = combine(
  callModel.$callRole,
  callPresenceModel.$shownPeerPresence,
  callMediaObservationModel.$peerVideoUnavailable,
  callModel.$peerMediaState,
  (role, presence, unavailable, media) =>
    getPeerInterruption(
      role,
      { ...presence, videoSuspended: primaryVideoSuspended(media, presence) },
      unavailable
    )
);
export const $isPeerInterrupted = combine(
  $peerInterruption,
  (interruption) => interruption !== null
);
export const $peerAudioNotice = combine(
  callModel.$callRole,
  callPresenceModel.$shownPeerPresence,
  callMediaObservationModel.$peerAudioUnavailable,
  getPeerAudioNotice
);
export const $shownPeerMedia = combine(
  callModel.$peerMediaState,
  $peerInterruption,
  toShownPeerMedia
);
