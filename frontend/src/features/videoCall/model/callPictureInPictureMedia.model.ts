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
import { getPeerInterruption } from "./peerView.helpers";
import * as peerViewModel from "./peerView.model";
import * as trackRecoveryModel from "./trackRecovery.model";

const peerTile = (cameraOnly: boolean) =>
  combine(
    {
      name: callModel.$activePeerName,
      media: callModel.$peerMediaState,
      phase: callModel.$callPhase,
      observed: callMediaObservationModel.$peerObservation,
      interruption: peerViewModel.$peerInterruption,
      presence: callPresenceModel.$shownPeerPresence,
      role: callModel.$callRole,
      audioNotice: peerViewModel.$peerAudioNotice,
    },
    ({ name, media, phase, observed, interruption, audioNotice, presence, role }) => {
      const separate = media.screenSharing && media.screenSharingSeparate;
      const sharing = media.screenSharing && !cameraOnly;
      const missingCamera = media.screenSharing && !separate;
      const camera = missingCamera ? null : (observed?.peerVideo ?? null);
      // Presence reports the primary video. Derive camera availability independently
      // while preserving the role-specific explanation for a camera suspended in the background.
      const cameraUnavailable =
        media.cameraOn &&
        media.cameraAvailable &&
        Boolean(
          media.cameraSuspended ||
          (camera && (phase === "active" || camera.hasBeenActive) && !camera.active)
        );
      const interrupted =
        cameraOnly && separate
          ? getPeerInterruption(
              role,
              {
                ...presence,
                videoSuspended: presence.presence === "background" && cameraUnavailable,
              },
              cameraUnavailable
            )
          : cameraOnly && missingCamera
            ? null
            : interruption;
      return toParticipant({
        name,
        media: cameraOnly
          ? {
              ...media,
              screenSharing: false,
              ...(missingCamera && { cameraOn: false, cameraAvailable: false }),
            }
          : media,
        phase,
        isSelf: false,
        sharing,
        video: sharing ? ((separate ? observed?.peerScreen : observed?.peerVideo) ?? null) : camera,
        camera,
        audio: observed?.peerAudio ?? null,
        videoInterruption: interrupted?.label ?? null,
        audioInterruption: audioNotice,
        cameraSuspended: interrupted !== null,
      });
    }
  );

const selfTile = (cameraOnly: boolean) =>
  combine(
    {
      media: callModel.$selfMediaState,
      phase: callModel.$callPhase,
      screen: callModel.$screenStream,
      observed: callMediaObservationModel.$selfObservation,
      presence: callPresenceModel.$selfPresence,
      capability: callPresenceModel.$backgroundCapability,
    },
    ({ media, phase, screen, observed, presence, capability }) => {
      const sharing = !cameraOnly && (media.screenSharing || screen !== null);
      // The own camera may be muted while the screen track continues. Only conservative platform
      // background capability and the observed *current* track determine actual suspension here.
      const videoSuspended = presence.presence === "background" && !capability.video;
      const audioSuspended = presence.presence === "background" && !capability.audio;
      return toParticipant({
        name: "Вы",
        isSelf: true,
        media: cameraOnly ? { ...media, screenSharing: false } : media,
        phase,
        sharing,
        video: sharing
          ? screen
            ? (observed?.localVideo ?? null)
            : null
          : (observed?.localCamera ?? null),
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

// The primary tile also supplies native Video PiP. Camera tiles never select a display.
export const $peerTile = peerTile(false);
export const $peerCameraTile = peerTile(true);
// Keep the remote stage attached to a live camera while the screen track is still arriving.
export const $nativePeerTile = combine($peerTile, $peerCameraTile, (primary, camera) =>
  primary.stream || !primary.media.screenSharingSeparate ? primary : camera
);
export const $selfTile = selfTile(false);
export const $selfCameraTile = selfTile(true);

export const $shareSide = combine(
  callModel.$peerMediaState,
  callModel.$selfMediaState,
  callModel.$screenStream,
  (peer, self, screen): "peer" | "self" | null =>
    peer.screenSharing ? "peer" : screen || self.screenSharing ? "self" : null
);
const $mediaErrors = createStore<CallMediaErrors>({ mic: null, camera: null });
export const $mediaError = combine(
  $mediaErrors,
  mediaControlsModel.$cameraTransmissionError,
  (errors, transmissionError) =>
    [toMediaErrorText(transmissionError ? { ...errors, camera: null } : errors), transmissionError]
      .filter(Boolean)
      .join(". ") || null
);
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
