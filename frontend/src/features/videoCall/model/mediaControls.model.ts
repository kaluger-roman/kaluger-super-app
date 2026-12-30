import { createEffect, createStore, sample, scopeBind } from "effector";

import { notificationsModel } from "@shared";

import type { CallMediaState } from "../videoCall.types";
import { CAMERA_FAILED_TEXT, CAMERA_TRANSMISSION_FAILED_TEXT } from "./call.constants";
import * as callModel from "./call.model";
import type { MediaPatch, MediaToggleContext } from "./call.types";
import * as currentCallModel from "./currentCall.model";
import { negotiateCamera } from "./mediaControls.helpers";
import { CAMERA_ONLY_CONSTRAINTS } from "./negotiation.constants";
import { getCameraTrack } from "./negotiation.helpers";
import { cameraIsSending, currentVideoTransceiver } from "./peerConnection.helpers";
import * as peerConnectionModel from "./peerConnection.model";
import { getSession, getUserMediaSafe } from "./webrtc.helpers";

export const $cameraTransmissionError = createStore<string | null>(null);

// Each toggle returns the media fields it changed, or null when nothing changed. The patch is
// applied to the state current at the end, so a toggle that finished meanwhile is kept.
const toggleMicFx = createEffect(({ callId, media }: MediaToggleContext): MediaPatch | null => {
  const session = callId ? getSession(callId) : undefined;
  if (!session?.localStream) return null;
  const micOn = !media.micOn;
  session.localStream.getAudioTracks().forEach((track) => {
    track.enabled = micOn;
  });
  return { micOn };
});

const toggleCameraFx = createEffect(
  async ({ callId, media }: MediaToggleContext): Promise<MediaPatch | null> => {
    if (!callId) return null;
    const session = getSession(callId);
    if (!session) return null;
    const negotiate = scopeBind(peerConnectionModel.sendOfferFx, { safe: true });
    const failed = scopeBind(peerConnectionModel.cameraNegotiationFailed, { safe: true });

    const existingTrack = session.cameraTrack;
    if (existingTrack) {
      const cameraOn = !media.cameraOn;
      existingTrack.enabled = cameraOn;
      if (cameraOn && session.localStream) {
        try {
          await negotiateCamera(callId, session, existingTrack, session.localStream, negotiate);
        } catch (error) {
          if (existingTrack.enabled) failed({ callId, rejected: false });
          existingTrack.enabled = false;
          throw error;
        }
      }
      return { cameraOn: existingTrack.enabled };
    }

    const videoStream = await getUserMediaSafe(CAMERA_ONLY_CONSTRAINTS);
    const videoTrack = getCameraTrack(videoStream);
    const sessionGone = getSession(callId) !== session || !session.localStream;
    if (!videoTrack || sessionGone || session.cameraTrack) {
      videoStream.getTracks().forEach((track) => track.stop());
      return null;
    }
    session.localStream?.addTrack(videoTrack);
    session.cameraTrack = videoTrack;
    try {
      await negotiateCamera(callId, session, videoTrack, videoStream, negotiate);
    } catch (error) {
      if (videoTrack.enabled) failed({ callId, rejected: false });
      videoTrack.stop();
      session.localStream?.removeTrack(videoTrack);
      session.cameraTrack = null;
      const slot = currentVideoTransceiver(session);
      if (slot?.sender.track === videoTrack) await slot.sender.replaceTrack(null);
      throw error;
    }
    return { cameraOn: videoTrack.enabled, cameraAvailable: true };
  }
);

export const negotiateRecoveredCameraFx = createEffect(async (callId: string): Promise<void> => {
  const session = getSession(callId);
  const track = session?.cameraTrack;
  if (!session?.localStream || !track) return;
  const negotiate = scopeBind(peerConnectionModel.sendOfferFx, { safe: true });
  const failed = scopeBind(peerConnectionModel.cameraNegotiationFailed, { safe: true });
  const succeeded = scopeBind(peerConnectionModel.cameraNegotiationSucceeded, { safe: true });
  try {
    await negotiateCamera(callId, session, track, session.localStream, negotiate);
    if (getSession(callId) === session && cameraIsSending(session)) succeeded(callId);
  } catch (error) {
    if (getSession(callId) === session && session.cameraTrack === track && track.enabled) {
      track.enabled = false;
      failed({ callId, rejected: false });
    }
    throw error;
  }
});

sample({
  clock: callModel.toggleMic,
  source: { callId: callModel.$callId, media: callModel.$selfMediaState },
  target: toggleMicFx,
});

sample({
  clock: callModel.toggleCamera,
  source: {
    callId: callModel.$callId,
    media: callModel.$selfMediaState,
    pending: toggleCameraFx.pending,
  },
  filter: ({ pending }) => !pending,
  fn: ({ callId, media }) => ({ callId, media }),
  target: toggleCameraFx,
});

// A mic or camera toggle of the current call is applied to the tracks (null: nothing changed).
export const mediaToggled = sample({
  clock: [
    currentCallModel.forCurrentCall(toggleMicFx.done, ({ params }) => params.callId),
    currentCallModel.forCurrentCall(toggleCameraFx.done, ({ params }) => params.callId),
  ],
  fn: ({ result }) => result,
});
sample({
  clock: mediaToggled,
  source: callModel.$selfMediaState,
  filter: (_, patch): patch is MediaPatch => patch !== null,
  fn: (media, patch): CallMediaState => ({ ...media, ...patch }),
  target: callModel.selfMediaStateChanged,
});

// A permission prompt answered after the call ended belongs to no call: stay silent.
export const cameraToggleFailed = sample({
  clock: currentCallModel.forCurrentCall(toggleCameraFx.fail, ({ params }) => params.callId),
  source: $cameraTransmissionError,
  fn: (transmissionError) => transmissionError ?? CAMERA_FAILED_TEXT,
});
sample({ clock: cameraToggleFailed, target: notificationsModel.showErrorEvent });

const currentCameraNegotiationFailed = currentCallModel.forCurrentCall(
  peerConnectionModel.cameraNegotiationFailed,
  ({ callId }) => callId
);
sample({
  clock: currentCameraNegotiationFailed,
  fn: () => CAMERA_TRANSMISSION_FAILED_TEXT,
  target: $cameraTransmissionError,
});
sample({
  clock: [
    toggleCameraFx,
    callModel.callTerminated,
    callModel.callRestored,
    callModel.$callAddress.updates,
    currentCallModel.forCurrentCall(
      peerConnectionModel.cameraNegotiationSucceeded,
      (callId) => callId
    ),
  ],
  fn: () => null,
  target: $cameraTransmissionError,
});
sample({
  clock: currentCameraNegotiationFailed,
  source: callModel.$selfMediaState,
  filter: ({ cameraOn }) => cameraOn,
  fn: (media): CallMediaState => ({ ...media, cameraOn: false }),
  target: callModel.selfMediaStateChanged,
});
sample({
  clock: currentCameraNegotiationFailed,
  filter: ({ rejected }) => rejected,
  fn: () => CAMERA_TRANSMISSION_FAILED_TEXT,
  target: notificationsModel.showErrorEvent,
});
sample({
  clock: currentCallModel.forCurrentCall(negotiateRecoveredCameraFx.fail, ({ params }) => params),
  fn: () => CAMERA_TRANSMISSION_FAILED_TEXT,
  target: notificationsModel.showErrorEvent,
});
