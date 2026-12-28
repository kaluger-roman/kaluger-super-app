import type { NativePictureInPictureHandle } from "./callPictureInPicture.types";
import {
  enableNativeAutoPictureInPicture,
  watchNativePictureInPicture,
  watchPictureInPictureClosed,
} from "./callPictureInPictureBrowser.helpers";
import { currentPictureInPictureTicket } from "./callPictureInPictureController.helpers";
import {
  registerPictureInPictureMediaSession,
  syncPictureInPictureMediaSession,
} from "./callPictureInPictureMediaSession.helpers";
import { NATIVE_VIDEO_EVENTS } from "./callPictureInPictureState.constants";
import type {
  PictureInPictureAction,
  PictureInPictureControllerEvent,
  PictureInPictureControllerState,
  PictureInPictureOwner,
  PictureInPictureTicket,
  PictureInPictureWindow,
} from "./callPictureInPictureState.types";

// Owns only the imperative browser registrations. The Effector state determines which ones are
// needed; callbacks carry the registration's owner or ticket back to the model for validation.
export class CallPictureInPictureResources {
  private owner: PictureInPictureOwner | null = null;
  private video: HTMLVideoElement | null = null;
  private window: PictureInPictureWindow | null = null;
  private unwatchOpener: (() => void) | null = null;
  private unwatchVideo: (() => void) | null = null;
  private unwatchWindow: (() => void) | null = null;
  private nativeAutoVideo: HTMLVideoElement | null = null;
  private disableNativeAuto: (() => void) | null = null;
  private unregisterSession: ((clearIndicators?: boolean) => void) | null = null;
  private sessionCanEnter = false;
  private sessionTicket: PictureInPictureTicket | null = null;

  constructor(private readonly dispatch: (event: PictureInPictureControllerEvent) => void) {}

  sync = (state: PictureInPictureControllerState): void => {
    const { owner, video } = state.context;
    if (owner !== this.owner) {
      this.unwatchOpener?.();
      this.unwatchOpener = null;
      this.unregisterSession?.(true);
      this.unregisterSession = null;
      this.sessionTicket = null;
      this.sessionCanEnter = false;
      this.unwatchVideo?.();
      this.unwatchVideo = null;
      this.video = null;
      this.owner = owner;
      if (owner) this.watchOpener(owner);
    }
    if (video !== this.video) {
      this.unwatchVideo?.();
      this.unwatchVideo = null;
      this.video = video;
      if (owner && video) this.watchVideo(owner, video);
    }
    this.syncWindow(state.operation?.window ?? null);
    this.syncNativeAuto(state);
    this.syncSession(state);
  };

  private watchOpener = (owner: PictureInPictureOwner) => {
    const { opener } = owner;
    const document = opener.document;
    const onVisibility = () =>
      this.dispatch({ type: "visibility", owner, visible: document.visibilityState !== "hidden" });
    const onBlur = () => this.dispatch({ type: "focus", owner, focused: false });
    const onFocus = () => this.dispatch({ type: "focus", owner, focused: true });
    const dismissMenu = (event: Event) => {
      if (event.isTrusted) this.dispatch({ type: "nativeMenuDismissed", owner });
    };
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("pointerdown", dismissMenu, true);
    document.addEventListener("keydown", dismissMenu, true);
    opener.addEventListener("blur", onBlur);
    opener.addEventListener("focus", onFocus);
    this.unwatchOpener = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerdown", dismissMenu, true);
      document.removeEventListener("keydown", dismissMenu, true);
      opener.removeEventListener("blur", onBlur);
      opener.removeEventListener("focus", onFocus);
    };
  };

  private watchVideo = (owner: PictureInPictureOwner, video: HTMLVideoElement) => {
    const ready = () => this.dispatch({ type: "refresh", owner, video });
    const entered = (handle: NativePictureInPictureHandle) =>
      this.dispatch({ type: "nativeEntered", owner, handle });
    const unwatch = watchNativePictureInPicture(video, entered, entered);
    const onContextMenu = (event: Event) => {
      if (event.isTrusted) this.dispatch({ type: "nativeMenu", owner, video });
    };
    video.addEventListener("contextmenu", onContextMenu);
    NATIVE_VIDEO_EVENTS.forEach((event) => video.addEventListener(event, ready));
    this.unwatchVideo = () => {
      unwatch(true);
      video.removeEventListener("contextmenu", onContextMenu);
      NATIVE_VIDEO_EVENTS.forEach((event) => video.removeEventListener(event, ready));
    };
  };

  private syncWindow = (window: PictureInPictureWindow | null) => {
    if (window === this.window) return;
    this.unwatchWindow?.();
    this.unwatchWindow = null;
    this.window = window;
    if (window)
      this.unwatchWindow = watchPictureInPictureClosed(window.handle, () =>
        this.dispatch({ type: "windowClosed", ticket: window.ticket, handle: window.handle })
      );
  };

  private syncNativeAuto = (state: PictureInPictureControllerState) => {
    const video =
      state.capability === "native" &&
      state.nativeReady &&
      !state.autoSuppressed &&
      state.operation?.status !== "closing" &&
      state.operation?.status !== "closeFailed"
        ? state.context.video
        : null;
    if (video === this.nativeAutoVideo) return;
    this.disableNativeAuto?.();
    this.nativeAutoVideo = video;
    this.disableNativeAuto = video ? enableNativeAutoPictureInPicture(video) : null;
  };

  private syncSession = (state: PictureInPictureControllerState) => {
    const { owner, microphoneActive, cameraActive } = state.context;
    if (!owner) return;
    const ticket = currentPictureInPictureTicket(state);
    const canEnter =
      state.operation?.status !== "closing" &&
      state.operation?.status !== "closeFailed" &&
      (state.capability === "document" || (state.capability === "native" && state.nativeReady));
    if (!canEnter && !ticket) {
      this.unregisterSession?.(true);
      this.unregisterSession = null;
      this.sessionTicket = null;
      this.sessionCanEnter = false;
      return;
    }
    if (
      !this.unregisterSession ||
      this.sessionTicket !== ticket ||
      this.sessionCanEnter !== canEnter
    ) {
      this.unregisterSession?.();
      this.sessionTicket = ticket;
      this.sessionCanEnter = canEnter;
      const registration = { active: true };
      const current = () => registration.active && this.owner === owner;
      const act = (action: PictureInPictureAction) => () => {
        if (current() && ticket) this.dispatch({ type: "systemAction", ticket, action });
      };
      const undo = registerPictureInPictureMediaSession(owner.opener.navigator, {
        enterPictureInPicture: canEnter
          ? (reason) => {
              if (current()) this.dispatch({ type: "systemOpen", owner, reason });
            }
          : undefined,
        ...(ticket
          ? { toggleMicrophone: act("mic"), toggleCamera: act("camera"), hangUp: act("hangUp") }
          : {}),
      });
      this.unregisterSession = (clearIndicators) => {
        registration.active = false;
        undo(clearIndicators);
      };
    }
    syncPictureInPictureMediaSession(owner.opener.navigator, { microphoneActive, cameraActive });
  };
}
