import { sample } from "effector";

import * as callModel from "./call.model";
import * as pipModel from "./callPictureInPicture.model";
import * as pipLifecycleModel from "./callPictureInPictureLifecycle.model";
import { resolvePictureInPictureAction } from "./callPictureInPictureState.helpers";
import * as peerAudioModel from "./peerAudio.model";
import * as trackRecoveryModel from "./trackRecovery.model";

const currentAction = sample({
  clock: pipLifecycleModel.actionRequested,
  source: {
    owner: pipModel.$owner,
    openWindow: pipLifecycleModel.$openWindow,
    mediaReady: callModel.$localMediaReady,
    screenSupported: callModel.$screenShareSupported,
    media: callModel.$selfMediaState,
  },
  filter: ({ owner, openWindow, mediaReady, screenSupported }, { ticket, action }) =>
    owner === ticket.owner &&
    openWindow?.ticket === ticket &&
    (action !== "screen" || (screenSupported && openWindow.handle.mode === "document")) &&
    (mediaReady || action === "hangUp" || action === "continue"),
  fn: ({ media }, request) => resolvePictureInPictureAction(request, media),
});
sample({
  clock: currentAction,
  filter: (action) => action === "mic",
  fn: () => undefined,
  target: callModel.toggleMic,
});
sample({
  clock: currentAction,
  filter: (action) => action === "camera",
  fn: () => undefined,
  target: callModel.toggleCamera,
});
sample({
  clock: currentAction,
  filter: (action) => action === "recoverMic" || action === "recoverCamera",
  fn: (action) => (action === "recoverMic" ? ("mic" as const) : ("camera" as const)),
  target: trackRecoveryModel.deviceRetryRequested,
});
sample({
  clock: currentAction,
  filter: (action) => action === "hangUp",
  fn: () => undefined,
  target: callModel.hangUp,
});
sample({
  clock: currentAction,
  filter: (action) => action === "continue",
  fn: () => undefined,
  target: peerAudioModel.continueCallClicked,
});

sample({
  clock: currentAction,
  filter: (action) => action === "screen",
  fn: () => undefined,
  target: callModel.toggleScreenShare,
});
