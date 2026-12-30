import type {
  CallPictureInPictureCapability,
  CallPictureInPictureHandle,
  EnterPictureInPictureReason,
  NativePictureInPictureHandle,
} from "./callPictureInPicture.types";

export type PictureInPictureOwner = {
  callId: string;
  opener: Window;
};

export type PictureInPictureTicket = {
  owner: PictureInPictureOwner;
};

export type PictureInPictureWindow = {
  ticket: PictureInPictureTicket;
  handle: CallPictureInPictureHandle;
};

type PictureInPictureStatus = "closed" | "opening" | "open" | "closing" | "closeFailed";
export type PictureInPictureAction = "mic" | "camera" | "hangUp" | "continue";
export type PictureInPictureActionRequest =
  | { ticket: PictureInPictureTicket; action: "mic" | "camera"; targetActive?: boolean }
  | { ticket: PictureInPictureTicket; action: "hangUp" | "continue" | "screen" };
export type PictureInPictureCommand =
  PictureInPictureAction | "screen" | "recoverMic" | "recoverCamera";
export type PictureInPictureOrigin = "manual" | "auto";

export type PictureInPictureSnapshot = {
  owner: PictureInPictureOwner | null;
  capability: CallPictureInPictureCapability;
  status: PictureInPictureStatus;
  openWindow: PictureInPictureWindow | null;
  errorText: string | null;
};

export type PictureInPicturePeerVideo = { callId: string; video: HTMLVideoElement };

export type PictureInPictureContext = {
  owner: PictureInPictureOwner | null;
  video: HTMLVideoElement | null;
  track: MediaStreamTrack | null;
  display?: boolean;
  microphoneActive: boolean;
  cameraActive: boolean;
};

export type NativeSourceSwitch = { ticket: PictureInPictureTicket; track: MediaStreamTrack };

export type PictureInPictureOperation = {
  ticket: PictureInPictureTicket;
  mode: Exclude<CallPictureInPictureCapability, "unavailable">;
  retired: boolean;
  switchingSource?: NativeSourceSwitch;
  nativeVideo: HTMLVideoElement | null;
  nativeTrack: MediaStreamTrack | null;
  status: Exclude<PictureInPictureStatus, "closed">;
  window: PictureInPictureWindow | null;
  closePending: boolean;
  closingDeparture: number | null;
  pendingNativeHandle: NativePictureInPictureHandle | null;
};

export type PictureInPictureControllerState = {
  context: PictureInPictureContext;
  capability: CallPictureInPictureCapability;
  nativeReady: boolean;
  nativeAutoSupported: boolean;
  operation: PictureInPictureOperation | null;
  retiredWindows: PictureInPictureWindow[];
  departureGeneration: number;
  visible: boolean;
  focused: boolean;
  away: boolean;
  autoSuppressed: boolean;
  nativeAutoDeparture: boolean;
  rejectLateNativeEntry: boolean;
  manualNativeEntryPending: boolean;
  errorText: string | null;
};

export type PictureInPictureOpenRequest = {
  ticket: PictureInPictureTicket;
  origin: PictureInPictureOrigin;
  nativeVideo: HTMLVideoElement | null;
  nativeTrack: MediaStreamTrack | null;
};

export type PictureInPictureCloseRequest = {
  ticket: PictureInPictureTicket;
  handle: CallPictureInPictureHandle;
  retired: boolean;
};

export type PictureInPictureControllerEvent =
  | { type: "context"; context: PictureInPictureContext }
  | { type: "refresh"; owner: PictureInPictureOwner; video: HTMLVideoElement }
  | { type: "nativeSwitchExpired"; source: NativeSourceSwitch }
  | { type: "visibility"; owner: PictureInPictureOwner; visible: boolean }
  | { type: "focus"; owner: PictureInPictureOwner; focused: boolean }
  | { type: "nativeMenu"; owner: PictureInPictureOwner; video: HTMLVideoElement }
  | { type: "nativeMenuDismissed"; owner: PictureInPictureOwner }
  | { type: "open"; owner: PictureInPictureOwner; origin: PictureInPictureOrigin }
  | {
      type: "systemOpen";
      owner: PictureInPictureOwner;
      reason: EnterPictureInPictureReason | undefined;
    }
  | { type: "nativeEntered"; owner: PictureInPictureOwner; handle: NativePictureInPictureHandle }
  | { type: "opened"; ticket: PictureInPictureTicket; handle: CallPictureInPictureHandle }
  | { type: "openRejected"; request: PictureInPictureOpenRequest }
  | { type: "closeFinished"; request: PictureInPictureCloseRequest; closed: boolean }
  | { type: "windowClosed"; ticket: PictureInPictureTicket; handle: CallPictureInPictureHandle }
  | { type: "return"; ticket: PictureInPictureTicket }
  | { type: "systemAction"; ticket: PictureInPictureTicket; action: PictureInPictureAction };

export type PictureInPictureBrowserObservation = {
  event: PictureInPictureControllerEvent;
  context: PictureInPictureContext;
  capability: CallPictureInPictureCapability;
  nativeReady: boolean;
  nativeAutoSupported: boolean;
  userActivated: boolean;
  visible: boolean;
  focused: boolean;
  openHandles: CallPictureInPictureHandle[];
};

export type PictureInPictureTransition = {
  state: PictureInPictureControllerState;
  request?: PictureInPictureOpenRequest;
  close?: PictureInPictureCloseRequest;
  focus?: PictureInPictureOwner;
  action?: PictureInPictureActionRequest;
  closedOwner?: PictureInPictureOwner;
  nativeSwitch?: NativeSourceSwitch;
};
