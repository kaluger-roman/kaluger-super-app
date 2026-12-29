export type CallPictureInPictureCapability = "document" | "native" | "unavailable";

export type NativePictureInPictureHandle =
  | {
      mode: "native";
      api: "standard";
      video: HTMLVideoElement;
      pictureInPictureWindow: PictureInPictureWindow;
    }
  | { mode: "native"; api: "webkit"; video: HTMLVideoElement };

export type CallPictureInPictureHandle =
  { mode: "document"; window: Window } | NativePictureInPictureHandle;

// Browser extensions not yet included in the project's DOM typings.
export type DocumentPictureInPictureApi = {
  readonly window?: Window | null;
  requestWindow(options: { width: number; height: number }): Promise<Window>;
};

export type WebKitPresentationMode = "inline" | "fullscreen" | "picture-in-picture";

export type WebKitPictureInPictureVideo = HTMLVideoElement & {
  readonly webkitPresentationMode: WebKitPresentationMode;
  webkitSupportsPresentationMode(mode: WebKitPresentationMode): boolean;
  webkitSetPresentationMode(mode: WebKitPresentationMode): void;
};

export type EnterPictureInPictureReason = "useraction" | "contentoccluded" | "other";

export type CallPictureInPictureMediaSessionCallbacks = {
  enterPictureInPicture?: (reason: EnterPictureInPictureReason | undefined) => void;
  toggleMicrophone?: () => void;
  toggleCamera?: () => void;
  hangUp?: () => void;
};

export type CallPictureInPictureMediaSessionState = {
  microphoneActive: boolean;
  cameraActive: boolean;
};

export type CallPictureInPictureMediaSessionAction =
  "enterpictureinpicture" | "togglemicrophone" | "togglecamera" | "hangup";

export type CallPictureInPictureMediaSession = {
  setActionHandler(
    action: CallPictureInPictureMediaSessionAction,
    handler: ((details: unknown) => void) | null
  ): void;
  setMicrophoneActive?(active: boolean): void;
  setCameraActive?(active: boolean): void;
};
