import { combine, createEvent, createStore, sample } from "effector";

import * as callModel from "./call.model";
import * as lifecycleModel from "./callPictureInPictureLifecycle.model";
import * as callPictureInPictureMediaModel from "./callPictureInPictureMedia.model";
import { EMPTY_PIP_CONTEXT } from "./callPictureInPictureState.constants";
import type {
  PictureInPictureContext,
  PictureInPictureOwner,
  PictureInPicturePeerVideo,
} from "./callPictureInPictureState.types";

const $acceptedCallId = combine(callModel.$callAddress, callModel.$callPhase, (address, phase) =>
  phase === "connecting" || phase === "active" ? (address?.callId ?? null) : null
);
const $host = createStore<PictureInPictureOwner | null>(null);
const $peerVideo = createStore<PictureInPicturePeerVideo | null>(null);
export const $owner = combine($host, $acceptedCallId, (host, callId) =>
  host?.callId === callId ? host : null
);
const $context = combine(
  $owner,
  $peerVideo,
  callPictureInPictureMediaModel.$nativePeerTile,
  callPictureInPictureMediaModel.$selfTile,
  (owner, registration, peer, self): PictureInPictureContext =>
    owner
      ? {
          owner,
          video: registration?.callId === owner.callId ? registration.video : null,
          track: peer.stream ? peer.videoTrack : null,
          display: peer.videoKind === "screen",
          microphoneActive: self.audioActive,
          cameraActive: self.cameraActive,
        }
      : EMPTY_PIP_CONTEXT
);

export const hostMounted = createEvent<PictureInPictureOwner>();
export const hostUnmounted = createEvent<PictureInPictureOwner>();
export const peerVideoMounted = createEvent<PictureInPicturePeerVideo>();
export const peerVideoUnmounted = createEvent<PictureInPicturePeerVideo>();

const acceptedHostMounted = sample({
  clock: hostMounted,
  source: $acceptedCallId,
  filter: (callId, host) => callId === host.callId,
  fn: (_, host) => host,
});
sample({ clock: acceptedHostMounted, target: $host });
sample({ clock: acceptedHostMounted, fn: () => undefined, target: lifecycleModel.resourcesNeeded });
sample({
  clock: hostUnmounted,
  source: $host,
  filter: (host, unmounted) => host === unmounted,
  fn: () => null,
  target: $host,
});
sample({
  clock: $acceptedCallId.updates,
  source: $host,
  filter: (host, callId) => Boolean(host && host.callId !== callId),
  fn: () => null,
  target: $host,
});
sample({
  clock: peerVideoMounted,
  source: $acceptedCallId,
  filter: (callId, registration) => callId === registration.callId,
  fn: (_, registration) => registration,
  target: $peerVideo,
});
sample({
  clock: peerVideoUnmounted,
  source: $peerVideo,
  filter: (current, registration) => current === registration,
  fn: () => null,
  target: $peerVideo,
});
sample({
  clock: $acceptedCallId.updates,
  source: $peerVideo,
  filter: (registration, callId) => Boolean(registration && registration.callId !== callId),
  fn: () => null,
  target: $peerVideo,
});

sample({ clock: $context.updates, target: lifecycleModel.contextChanged });
sample({
  clock: lifecycleModel.windowClosed,
  source: $owner,
  filter: (owner, closed) => owner === closed,
  fn: () => undefined,
  target: callPictureInPictureMediaModel.mediaErrorCleared,
});
