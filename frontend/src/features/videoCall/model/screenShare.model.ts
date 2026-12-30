import { combine, createEffect, createEvent, sample, scopeBind } from "effector";

import { notificationsModel } from "@shared";

import type { CallMediaState } from "../videoCall.types";
import {
  SCREEN_SHARE_BUSY_TEXT,
  SCREEN_SHARE_FAILED_TEXT,
  SCREEN_SHARE_STOP_FAILED_TEXT,
} from "./call.constants";
import { hasCallId, isPickerDismissed } from "./call.helpers";
import * as callModel from "./call.model";
import { readLocalTrackMutes, toSelfPresence, withVideoSuspensions } from "./callPresence.helpers";
import * as callPresenceModel from "./callPresence.model";
import * as currentCallModel from "./currentCall.model";
import * as peerConnectionModel from "./peerConnection.model";
import { attachScreen, pickScreen, releaseScreen, stoppedScreenMedia } from "./screenShare.helpers";
import { getSession } from "./webrtc.helpers";
import type { ScreenSelection } from "./webrtc.types";

const $peerSharing = callModel.$peerMediaState.map((media) => media.screenSharing);
const $selfSharing = callModel.$selfMediaState.map((media) => media.screenSharing);
const screenShareEnded = createEvent<MediaStream>();
const busy = createEvent<string>();

// Run in the opener's click task. Closing Document PiP must not stop the capture.
const pickScreenFx = createEffect(pickScreen);

const startScreenShareFx = createEffect(
  async ({ selection, peer }: { selection: ScreenSelection; peer: CallMediaState }) => {
    const { callId, stream, session } = selection;
    if (getSession(callId) !== session || session.screenStream) {
      stream.getTracks().forEach((item) => item.stop());
      return null;
    }
    if (peer.screenSharing) {
      stream.getTracks().forEach((item) => item.stop());
      scopeBind(busy, { safe: true })(SCREEN_SHARE_BUSY_TEXT);
      return null;
    }
    return attachScreen(
      selection,
      peer.screenSharingSeparate !== undefined,
      scopeBind(screenShareEnded, { safe: true }),
      scopeBind(peerConnectionModel.sendOfferFx, { safe: true })
    );
  }
);

const stopScreenShareFx = createEffect(async (callId: string) => {
  const session = getSession(callId);
  if (session?.screenStream) await releaseScreen(session);
});

export const $pending = combine(
  pickScreenFx.pending,
  startScreenShareFx.pending,
  stopScreenShareFx.pending,
  (picking, starting, stopping) => picking || starting || stopping
);

sample({
  clock: callModel.toggleScreenShare,
  source: { selfSharing: $selfSharing, peerSharing: $peerSharing },
  filter: ({ selfSharing, peerSharing }) => !selfSharing && peerSharing,
  fn: () => SCREEN_SHARE_BUSY_TEXT,
  target: busy,
});
sample({ clock: busy, target: [notificationsModel.showInfoEvent, callModel.$screenShareError] });

const pickRequested = sample({
  clock: callModel.toggleScreenShare,
  source: {
    callId: callModel.$callId,
    selfSharing: $selfSharing,
    peerSharing: $peerSharing,
    pending: $pending,
  },
  filter: ({ selfSharing, peerSharing, pending }) => !selfSharing && !peerSharing && !pending,
  fn: ({ callId }) => callId,
});
sample({ clock: pickRequested, filter: hasCallId, target: pickScreenFx });

// The initial capability can arrive while the browser picker is open. Freeze the
// selected mode from this point until stop, including across ICE and peer restarts.
const picked = sample({
  clock: pickScreenFx.doneData,
  filter: (selection): selection is ScreenSelection => selection !== null,
});
sample({
  clock: picked,
  source: callModel.$peerMediaState,
  fn: (peer, selection) => ({ selection, peer }),
  target: startScreenShareFx,
});

const rejectedScreen = sample({
  clock: peerConnectionModel.screenNegotiationFailed,
  source: callModel.$screenStream,
  filter: (current, failed) => current === failed,
  fn: (_, failed) => failed,
});
sample({
  clock: rejectedScreen,
  fn: () => SCREEN_SHARE_FAILED_TEXT,
  target: callModel.$screenShareError,
});
// Both pickers can finish before either media state arrives. The original caller
// wins a simultaneous upgraded start; yield to an older client which cannot arbitrate.
const simultaneousShare = sample({
  clock: [callModel.$selfMediaState.updates, callModel.$peerMediaState.updates],
  source: {
    selfSharing: $selfSharing,
    peer: callModel.$peerMediaState,
    incoming: callModel.$incomingCall,
    stopping: stopScreenShareFx.pending,
  },
  filter: ({ selfSharing, peer, incoming, stopping }) =>
    selfSharing &&
    peer.screenSharing &&
    !stopping &&
    (incoming !== null || peer.screenSharingSeparate === undefined),
});
sample({ clock: simultaneousShare, fn: () => SCREEN_SHARE_BUSY_TEXT, target: busy });
const currentEnded = sample({
  clock: [screenShareEnded, rejectedScreen],
  source: callModel.$screenStream,
  filter: (current, ended) => current === ended,
});
const stopRequested = sample({
  clock: [callModel.toggleScreenShare, currentEnded, simultaneousShare],
  source: {
    callId: callModel.$callId,
    selfSharing: $selfSharing,
    stopping: stopScreenShareFx.pending,
  },
  filter: ({ selfSharing, stopping }) => selfSharing && !stopping,
  fn: ({ callId }) => callId,
});
sample({ clock: stopRequested, filter: hasCallId, target: stopScreenShareFx });

const currentCallShare = sample({
  clock: currentCallModel.forCurrentCall(
    startScreenShareFx.done,
    ({ params }) => params.selection.callId
  ),
  fn: ({ result }) => result,
});
const sharingStarted = sample({
  clock: currentCallShare,
  filter: (result): result is NonNullable<typeof result> => result !== null,
});

const sharingStopped = currentCallModel.forCurrentCall(
  stopScreenShareFx.finally,
  ({ params }) => params
);

sample({
  clock: sharingStarted,
  fn: ({ stream }) => stream,
  target: callModel.screenStreamChanged,
});
sample({ clock: sharingStopped, fn: () => null, target: callModel.screenStreamChanged });
sample({
  clock: sharingStarted,
  source: {
    media: callModel.$selfMediaState,
    local: callModel.$localStream,
    visible: callPresenceModel.$isVisible,
    capability: callPresenceModel.$backgroundCapability,
  },
  fn: ({ media, local, visible, capability }, { stream, separate }): CallMediaState => ({
    ...withVideoSuspensions(
      media,
      toSelfPresence({ visible, capability, mutes: readLocalTrackMutes(local, stream) })
    ),
    screenSharing: true,
    screenSharingSeparate: separate,
  }),
  target: callModel.selfMediaStateChanged,
});
sample({
  clock: sharingStopped,
  source: callModel.$selfMediaState,
  fn: stoppedScreenMedia,
  target: callModel.selfMediaStateChanged,
});

sample({
  clock: currentCallModel.forCurrentCall(stopScreenShareFx.fail, ({ params }) => params),
  fn: () => SCREEN_SHARE_STOP_FAILED_TEXT,
  target: [notificationsModel.showErrorEvent, callModel.$screenShareError],
});

sample({
  clock: [
    currentCallModel
      .forCurrentCall(pickScreenFx.fail, ({ params }) => params)
      .filter({ fn: ({ error }) => !isPickerDismissed(error) }),
    currentCallModel.forCurrentCall(
      startScreenShareFx.fail,
      ({ params }) => params.selection.callId
    ),
  ],
  fn: () => SCREEN_SHARE_FAILED_TEXT,
  target: [notificationsModel.showErrorEvent, callModel.$screenShareError],
});
sample({
  clock: [pickScreenFx, callModel.callTerminated],
  fn: () => null,
  target: callModel.$screenShareError,
});
sample({
  clock: $peerSharing,
  source: callModel.$screenShareError,
  filter: (error, sharing) => !sharing && error === SCREEN_SHARE_BUSY_TEXT,
  fn: () => null,
  target: callModel.$screenShareError,
});
