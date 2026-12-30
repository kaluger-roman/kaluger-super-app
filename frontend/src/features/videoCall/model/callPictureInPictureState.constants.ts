import type {
  PictureInPictureContext,
  PictureInPictureControllerState,
} from "./callPictureInPictureState.types";

export const EMPTY_PIP_CONTEXT: PictureInPictureContext = {
  owner: null,
  video: null,
  track: null,
  microphoneActive: false,
  cameraActive: false,
};

export const EMPTY_PIP_STATE: PictureInPictureControllerState = {
  context: EMPTY_PIP_CONTEXT,
  capability: "unavailable",
  nativeReady: false,
  nativeAutoSupported: false,
  operation: null,
  retiredWindows: [],
  departureGeneration: 0,
  visible: true,
  focused: false,
  away: false,
  autoSuppressed: false,
  nativeAutoDeparture: false,
  rejectLateNativeEntry: false,
  manualNativeEntryPending: false,
  errorText: null,
};

export const OPEN_FAILED_TEXT =
  "Не удалось открыть «Картинку в картинке». Продолжайте звонок в основном окне.";
export const CLOSE_FAILED_TEXT = "Не удалось закрыть «Картинку в картинке». Попробуйте ещё раз.";
export const NATIVE_UNREADY_TEXT = "Видео собеседника пока недоступно для «Картинки в картинке».";
export const NATIVE_HAVE_CURRENT_DATA = 2;
// Allow a new stream to produce frames, then retire a system window without playable video.
export const NATIVE_SOURCE_SWITCH_TIMEOUT_MS = 3000;
export const PIP_MEDIA_DEVICES = ["mic", "camera"] as const;
export const NATIVE_VIDEO_EVENTS = [
  "loadedmetadata",
  "loadeddata",
  "resize",
  "emptied",
  "playing",
  "pause",
  "error",
];
