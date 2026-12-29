import { combine, createEvent, createStore, sample } from "effector";

import * as callModel from "./call.model";
import * as callBannerModel from "./callBanner.model";
import * as callMediaObservationModel from "./callMediaObservation.model";
import {
  toMediaErrorText,
  toParticipant,
  toRecoveryErrors,
} from "./callPictureInPictureMedia.helpers";
import type { CallMediaErrors } from "./callPictureInPictureMedia.types";
import * as callPresenceModel from "./callPresence.model";
import * as mediaControlsModel from "./mediaControls.model";
import * as peerViewModel from "./peerView.model";
import * as trackRecoveryModel from "./trackRecovery.model";

export const $peerTile = combine(
  {
    name: callModel.$activePeerName,
    media: callModel.$peerMediaState,
    phase: callModel.$callPhase,
    observed: callMediaObservationModel.$peerObservation,
    interruption: peerViewModel.$peerInterruption,
    audioNotice: peerViewModel.$peerAudioNotice,
  },
  ({ name, media, phase, observed, interruption, audioNotice }) =>
    toParticipant({
      name,
      media,
      phase,
      isSelf: false,
      sharing: media.screenSharing,
      video: observed?.peerVideo ?? null,
      camera: media.screenSharing ? null : (observed?.peerVideo ?? null),
      audio: observed?.peerAudio ?? null,
      videoInterruption: interruption?.label ?? null,
      audioInterruption: audioNotice,
      cameraSuspended: interruption !== null,
    })
);

export const $selfTile = combine(
  {
    media: callModel.$selfMediaState,
    phase: callModel.$callPhase,
    screen: callModel.$screenStream,
    observed: callMediaObservationModel.$selfObservation,
    presence: callPresenceModel.$selfPresence,
    capability: callPresenceModel.$backgroundCapability,
  },
  ({ media, phase, screen, observed, presence, capability }) => {
    const sharing = media.screenSharing || screen !== null;
    // The own camera may be muted while the screen track continues. Only conservative platform
    // background capability and the observed *current* track determine actual suspension here.
    const videoSuspended = presence.presence === "background" && !capability.video;
    const audioSuspended = presence.presence === "background" && !capability.audio;
    return toParticipant({
      name: "Вы",
      isSelf: true,
      media,
      phase,
      sharing,
      video: sharing && !screen ? null : (observed?.localVideo ?? null),
      camera: observed?.localCamera ?? null,
      audio: observed?.localAudio ?? null,
      videoInterruption:
        videoSuspended && (sharing || media.cameraOn)
          ? sharing
            ? "Демонстрация экрана временно недоступна"
            : "Камера временно недоступна"
          : null,
      audioInterruption: audioSuspended ? "Микрофон временно недоступен" : null,
      cameraSuspended: videoSuspended,
    });
  }
);

export const $shareSide = combine(
  callModel.$peerMediaState,
  callModel.$selfMediaState,
  callModel.$screenStream,
  (peer, self, screen): "peer" | "self" | null =>
    screen || self.screenSharing ? "self" : peer.screenSharing ? "peer" : null
);
const $mediaErrors = createStore<CallMediaErrors>({ mic: null, camera: null });
export const $mediaError = $mediaErrors.map(toMediaErrorText);
export const $bannerText = combine(
  $mediaError,
  callBannerModel.$callBannerText,
  (error, banner) => [banner, error].filter(Boolean).join(" ") || null
);

export const mediaErrorCleared = createEvent();
sample({
  clock: [
    mediaErrorCleared,
    callModel.callTerminated,
    callModel.$callAddress.updates,
    callModel.callRestored,
  ],
  fn: (): CallMediaErrors => ({ mic: null, camera: null }),
  target: $mediaErrors,
});
sample({
  clock: callModel.toggleMic,
  source: $mediaErrors,
  fn: (errors): CallMediaErrors => ({ ...errors, mic: null }),
  target: $mediaErrors,
});
sample({
  clock: callModel.toggleCamera,
  source: $mediaErrors,
  fn: (errors): CallMediaErrors => ({ ...errors, camera: null }),
  target: $mediaErrors,
});
sample({
  clock: trackRecoveryModel.deviceRetryRequested,
  source: $mediaErrors,
  fn: (errors, device): CallMediaErrors => ({ ...errors, [device]: null }),
  target: $mediaErrors,
});
sample({
  clock: mediaControlsModel.cameraToggleFailed,
  source: $mediaErrors,
  fn: (errors): CallMediaErrors => ({ ...errors, camera: "failed" }),
  target: $mediaErrors,
});
sample({
  clock: trackRecoveryModel.currentCallRecovery,
  source: $mediaErrors,
  fn: (errors, { result }) => toRecoveryErrors(errors, result),
  target: $mediaErrors,
});
sample({
  clock: callMediaObservationModel.$selfObservation.updates,
  source: $mediaErrors,
  fn: (errors, observed): CallMediaErrors => ({
    mic: observed?.localAudio.available ? null : errors.mic,
    camera: observed?.localCamera.available ? null : errors.camera,
  }),
  target: $mediaErrors,
});
