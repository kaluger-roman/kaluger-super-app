import { combine, createEffect, createEvent, createStore, sample, scopeBind } from "effector";
import { delay } from "patronum";

import {
  closePictureInPictureHandle,
  requestPictureInPicture,
} from "./callPictureInPictureBrowser.helpers";
import {
  observePictureInPictureEvent,
  toPictureInPictureSnapshot,
  transitionPictureInPicture,
} from "./callPictureInPictureController.helpers";
import { CallPictureInPictureResources } from "./callPictureInPictureResources.helpers";
import {
  EMPTY_PIP_STATE,
  NATIVE_SOURCE_SWITCH_TIMEOUT_MS,
} from "./callPictureInPictureState.constants";
import type {
  NativeSourceSwitch,
  PictureInPictureActionRequest,
  PictureInPictureCloseRequest,
  PictureInPictureContext,
  PictureInPictureControllerEvent,
  PictureInPictureControllerState,
  PictureInPictureOpenRequest,
  PictureInPictureOwner,
  PictureInPictureTicket,
  PictureInPictureTransition,
} from "./callPictureInPictureState.types";

const $state = createStore<PictureInPictureControllerState>(EMPTY_PIP_STATE);
const $resources = createStore<CallPictureInPictureResources | null>(null);
const $snapshot = $state.map(toPictureInPictureSnapshot);
export const $status = $snapshot.map(({ status }) => status);
export const $capability = $snapshot.map(({ capability }) => capability);
export const $openWindow = $snapshot.map(({ openWindow }) => openWindow);
export const $errorText = $snapshot.map(({ errorText }) => errorText);
const $resourceContext = combine({ resources: $resources, state: $state });

export const resourcesNeeded = createEvent();
export const contextChanged = createEvent<PictureInPictureContext>();
export const windowClosed = createEvent<PictureInPictureOwner>();
export const openRequested = createEvent<PictureInPictureOwner>();
export const returnRequested = createEvent<PictureInPictureTicket>();
export const actionRequested = createEvent<PictureInPictureActionRequest>();
const controllerEvent = createEvent<PictureInPictureControllerEvent>();
const transitioned = createEvent<PictureInPictureTransition>();

const createResourcesFx = createEffect(
  () => new CallPictureInPictureResources(scopeBind(controllerEvent, { safe: true }))
);
const syncResourcesFx = createEffect(
  (params: { resources: CallPictureInPictureResources; state: PictureInPictureControllerState }) =>
    params.resources.sync(params.state)
);
const observeBrowserFx = createEffect(observePictureInPictureEvent);
const openWindowFx = createEffect((request: PictureInPictureOpenRequest) =>
  requestPictureInPicture(request.ticket.owner.opener, request.nativeVideo, request.nativeTrack)
);
const closeWindowFx = createEffect((request: PictureInPictureCloseRequest) =>
  closePictureInPictureHandle(request.handle)
);
const focusOpenerFx = createEffect((owner: PictureInPictureOwner): void => {
  try {
    owner.opener.focus();
  } catch {
    // The platform may refuse to focus the main window after closing PiP.
  }
});

sample({
  clock: resourcesNeeded,
  source: $resources,
  filter: (resources) => !resources,
  fn: () => undefined,
  target: createResourcesFx,
});
sample({ clock: createResourcesFx.doneData, target: $resources });
sample({
  clock: contextChanged,
  fn: (context): PictureInPictureControllerEvent => ({ type: "context", context }),
  target: controllerEvent,
});
sample({
  clock: openRequested,
  fn: (owner): PictureInPictureControllerEvent => ({ type: "open", owner, origin: "manual" }),
  target: controllerEvent,
});
sample({
  clock: returnRequested,
  fn: (ticket): PictureInPictureControllerEvent => ({ type: "return", ticket }),
  target: controllerEvent,
});

// State transitions are pure and run against the current store after the browser is observed.
// Opening still starts in the same synchronous event chain to preserve user activation.
sample({
  clock: controllerEvent,
  source: $state,
  fn: (state, event) => ({ state, event }),
  target: observeBrowserFx,
});
sample({
  clock: observeBrowserFx.doneData,
  source: $state,
  fn: transitionPictureInPicture,
  target: transitioned,
});
sample({ clock: transitioned, fn: ({ state }) => state, target: $state });
const nativeSwitchStarted = sample({
  clock: transitioned.map(({ nativeSwitch }) => nativeSwitch),
  filter: (source): source is NativeSourceSwitch => source !== undefined,
});
sample({
  clock: delay({ source: nativeSwitchStarted, timeout: NATIVE_SOURCE_SWITCH_TIMEOUT_MS }),
  fn: (source): PictureInPictureControllerEvent => ({ type: "nativeSwitchExpired", source }),
  target: controllerEvent,
});
sample({
  clock: $resourceContext.updates,
  filter: (
    params
  ): params is {
    resources: CallPictureInPictureResources;
    state: PictureInPictureControllerState;
  } => params.resources !== null,
  target: syncResourcesFx,
});

sample({
  clock: sample({ clock: transitioned, fn: ({ request }) => request ?? null }),
  filter: (request): request is PictureInPictureOpenRequest => request !== null,
  target: openWindowFx,
});
sample({
  clock: sample({ clock: transitioned, fn: ({ close }) => close ?? null }),
  filter: (request): request is PictureInPictureCloseRequest => request !== null,
  target: closeWindowFx,
});
sample({
  clock: sample({ clock: transitioned, fn: ({ focus }) => focus ?? null }),
  filter: (owner): owner is PictureInPictureOwner => owner !== null,
  target: focusOpenerFx,
});
sample({
  clock: sample({ clock: transitioned, fn: ({ action }) => action ?? null }),
  filter: (action): action is PictureInPictureActionRequest => action !== null,
  target: actionRequested,
});
sample({
  clock: sample({ clock: transitioned, fn: ({ closedOwner }) => closedOwner ?? null }),
  filter: (owner): owner is PictureInPictureOwner => owner !== null,
  target: windowClosed,
});

sample({
  clock: openWindowFx.done,
  fn: ({ params, result }): PictureInPictureControllerEvent => ({
    type: "opened",
    ticket: params.ticket,
    handle: result,
  }),
  target: controllerEvent,
});
sample({
  clock: openWindowFx.fail,
  fn: ({ params }): PictureInPictureControllerEvent => ({ type: "openRejected", request: params }),
  target: controllerEvent,
});
sample({
  clock: closeWindowFx.done,
  fn: ({ params, result }): PictureInPictureControllerEvent => ({
    type: "closeFinished",
    request: params,
    closed: result,
  }),
  target: controllerEvent,
});
