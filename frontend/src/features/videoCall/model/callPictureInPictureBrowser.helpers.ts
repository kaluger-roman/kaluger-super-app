import type {
  CallPictureInPictureCapability,
  CallPictureInPictureHandle,
  DocumentPictureInPictureApi,
  NativePictureInPictureHandle,
  WebKitPictureInPictureVideo,
  WebKitPresentationMode,
} from "./callPictureInPicture.types";
import { NATIVE_HAVE_CURRENT_DATA } from "./callPictureInPictureState.constants";

const isDocumentPictureInPictureApi = (value: unknown): value is DocumentPictureInPictureApi =>
  typeof value === "object" &&
  value !== null &&
  "requestWindow" in value &&
  typeof value.requestWindow === "function";

const getDocumentPictureInPictureApi = (opener: Window): DocumentPictureInPictureApi | null => {
  if (!("documentPictureInPicture" in opener)) return null;
  const api = opener.documentPictureInPicture;
  return isDocumentPictureInPictureApi(api) ? api : null;
};

const isWebKitVideo = (video: HTMLVideoElement): video is WebKitPictureInPictureVideo =>
  "webkitPresentationMode" in video &&
  typeof video.webkitPresentationMode === "string" &&
  "webkitSupportsPresentationMode" in video &&
  typeof video.webkitSupportsPresentationMode === "function" &&
  "webkitSetPresentationMode" in video &&
  typeof video.webkitSetPresentationMode === "function";

const canUseStandardPictureInPicture = (video: HTMLVideoElement): boolean =>
  video.ownerDocument.pictureInPictureEnabled === true &&
  typeof video.requestPictureInPicture === "function" &&
  typeof video.ownerDocument.exitPictureInPicture === "function";

const canUseWebKitPictureInPicture = (
  video: HTMLVideoElement
): video is WebKitPictureInPictureVideo => {
  if (!isWebKitVideo(video)) return false;
  if (
    typeof video.requestPictureInPicture === "function" &&
    video.ownerDocument.pictureInPictureEnabled === false
  )
    return false;
  try {
    return video.webkitSupportsPresentationMode("picture-in-picture");
  } catch {
    return false;
  }
};

export const getPictureInPictureCapability = (
  opener: Window,
  video: HTMLVideoElement | null
): CallPictureInPictureCapability => {
  if (getDocumentPictureInPictureApi(opener)) return "document";
  const candidate = video ?? opener.document.createElement("video");
  if (canUseStandardPictureInPicture(candidate) || canUseWebKitPictureInPicture(candidate)) {
    return "native";
  }
  return "unavailable";
};

export const isNativePictureInPictureReady = (
  video: HTMLVideoElement | null,
  track: MediaStreamTrack | null
): boolean => {
  if (!video || !track || video.disablePictureInPicture || video.paused) return false;
  if (track.kind !== "video" || track.readyState !== "live" || !track.enabled || track.muted) {
    return false;
  }
  const stream = video.srcObject;
  return Boolean(
    stream &&
    "getVideoTracks" in stream &&
    typeof stream.getVideoTracks === "function" &&
    stream.getVideoTracks().includes(track) &&
    video.readyState >= NATIVE_HAVE_CURRENT_DATA &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  );
};

// The standard API has two identities: the source video and the window returned at each entry.
// A late request/leave for the same video must not exit a newer window.
const nativeWindows = new WeakMap<HTMLVideoElement, PictureInPictureWindow>();
const closedNativeWindows = new WeakSet<PictureInPictureWindow>();
const webKitHandles = new WeakMap<
  HTMLVideoElement,
  Extract<NativePictureInPictureHandle, { api: "webkit" }>
>();
const autoOwners = new WeakMap<HTMLVideoElement, symbol>();
const nativeWatchers = new WeakMap<HTMLVideoElement, () => void>();

const isNativePictureInPictureEvent = (event: Event): event is PictureInPictureEvent =>
  "pictureInPictureWindow" in event &&
  typeof event.pictureInPictureWindow === "object" &&
  event.pictureInPictureWindow !== null;

const forgetNativeWindow = (video: HTMLVideoElement, window: PictureInPictureWindow): void => {
  closedNativeWindows.add(window);
  if (nativeWindows.get(video) === window) nativeWindows.delete(video);
};

// WebKit has no separate window object. Reuse the handle for the observed presentation only.
const webKitHandleFor = (video: HTMLVideoElement): NativePictureInPictureHandle => {
  const existing = webKitHandles.get(video);
  if (existing) return existing;
  const handle = { mode: "native", api: "webkit", video } as const;
  webKitHandles.set(video, handle);
  return handle;
};

const hasAnotherPictureInPictureVideo = (
  ownerDocument: Document,
  video?: HTMLVideoElement
): boolean => {
  if (ownerDocument.pictureInPictureElement && ownerDocument.pictureInPictureElement !== video) {
    return true;
  }
  return Array.from(ownerDocument.querySelectorAll("video")).some(
    (element) =>
      element !== video &&
      isWebKitVideo(element) &&
      element.webkitPresentationMode === "picture-in-picture"
  );
};

const changeWebKitPresentationMode = (
  video: WebKitPictureInPictureVideo,
  mode: WebKitPresentationMode
): Promise<boolean> =>
  new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener("webkitpresentationmodechanged", onModeChanged);
    };
    const finish = (changed: boolean) => {
      cleanup();
      resolve(changed);
    };
    const onModeChanged = () => {
      if (video.webkitPresentationMode === mode) finish(true);
    };
    // WebKit can decline a void request without a presentation-mode change event.
    const timeout = setTimeout(() => finish(video.webkitPresentationMode === mode), 3000);
    video.addEventListener("webkitpresentationmodechanged", onModeChanged);
    try {
      video.webkitSetPresentationMode(mode);
      onModeChanged();
    } catch (error) {
      cleanup();
      reject(error);
    }
  });

export const requestPictureInPicture = async (
  opener: Window,
  video: HTMLVideoElement | null,
  track: MediaStreamTrack | null
): Promise<CallPictureInPictureHandle> => {
  const documentApi = getDocumentPictureInPictureApi(opener);
  if (documentApi) {
    if (
      (documentApi.window && !documentApi.window.closed) ||
      hasAnotherPictureInPictureVideo(opener.document)
    ) {
      throw new DOMException("Другое плавающее окно уже открыто", "InvalidStateError");
    }
    const pipWindow = await documentApi.requestWindow({ width: 480, height: 270 });
    return { mode: "document", window: pipWindow };
  }

  if (getPictureInPictureCapability(opener, video) === "unavailable") {
    throw new DOMException("Браузер не поддерживает плавающее окно", "NotSupportedError");
  }
  if (
    !video ||
    video.ownerDocument !== opener.document ||
    !isNativePictureInPictureReady(video, track)
  ) {
    throw new DOMException("Видео собеседника сейчас недоступно", "InvalidStateError");
  }
  if (hasAnotherPictureInPictureVideo(video.ownerDocument, video)) {
    throw new DOMException("Другое плавающее окно уже открыто", "InvalidStateError");
  }
  if (canUseStandardPictureInPicture(video)) {
    const previousWindow = nativeWindows.get(video);
    const pictureInPictureWindow = await video.requestPictureInPicture();
    const currentWindow = nativeWindows.get(video);
    if (
      video.ownerDocument.pictureInPictureElement === video &&
      !closedNativeWindows.has(pictureInPictureWindow) &&
      (!currentWindow || currentWindow === previousWindow)
    ) {
      nativeWindows.set(video, pictureInPictureWindow);
    }
    return { mode: "native", api: "standard", video, pictureInPictureWindow };
  }
  if (canUseWebKitPictureInPicture(video)) {
    if (video.webkitPresentationMode !== "picture-in-picture") webKitHandles.delete(video);
    if (!(await changeWebKitPresentationMode(video, "picture-in-picture"))) {
      throw new DOMException("Не удалось открыть плавающее окно", "NotAllowedError");
    }
    return webKitHandleFor(video);
  }
  throw new DOMException("Браузер не поддерживает плавающее окно", "NotSupportedError");
};

export const isSamePictureInPictureHandle = (
  first: CallPictureInPictureHandle,
  second: CallPictureInPictureHandle
): boolean => {
  if (first.mode === "document")
    return second.mode === "document" && first.window === second.window;
  if (second.mode !== "native" || first.video !== second.video || first.api !== second.api)
    return false;
  if (first.api === "standard") {
    return (
      second.api === "standard" && first.pictureInPictureWindow === second.pictureInPictureWindow
    );
  }
  return first === second;
};

export const isPictureInPictureHandleOpen = (handle: CallPictureInPictureHandle): boolean => {
  if (handle.mode === "document") return !handle.window.closed;
  const { video } = handle;
  if (handle.api === "standard") {
    return (
      video.ownerDocument.pictureInPictureElement === video &&
      nativeWindows.get(video) === handle.pictureInPictureWindow
    );
  }
  return (
    isWebKitVideo(video) &&
    video.webkitPresentationMode === "picture-in-picture" &&
    webKitHandles.get(video) === handle
  );
};

export const closePictureInPictureHandle = async (
  handle: CallPictureInPictureHandle
): Promise<boolean> => {
  if (isPictureInPictureHandleOpen(handle)) {
    try {
      if (handle.mode === "document") handle.window.close();
      else if (handle.api === "standard") await handle.video.ownerDocument.exitPictureInPicture();
      else if (isWebKitVideo(handle.video))
        await changeWebKitPresentationMode(handle.video, "inline");
    } catch {
      // The browser may have already closed the window or rejected the requested exit.
    }
  }
  const closed = !isPictureInPictureHandleOpen(handle);
  if (closed && handle.mode === "native") {
    if (handle.api === "standard") forgetNativeWindow(handle.video, handle.pictureInPictureWindow);
    else if (webKitHandles.get(handle.video) === handle) webKitHandles.delete(handle.video);
  }
  return closed;
};

export const watchPictureInPictureClosed = (
  handle: CallPictureInPictureHandle,
  onClosed: () => void
): (() => void) => {
  if (handle.mode === "document") {
    handle.window.addEventListener("pagehide", onClosed, { once: true });
    return () => handle.window.removeEventListener("pagehide", onClosed);
  }
  const { video } = handle;
  const eventName =
    handle.api === "standard" ? "leavepictureinpicture" : "webkitpresentationmodechanged";
  const onPresentationChanged = (event: Event) => {
    if (handle.api === "standard") {
      if (isNativePictureInPictureEvent(event)) {
        if (event.pictureInPictureWindow !== handle.pictureInPictureWindow) return;
      } else if (isPictureInPictureHandleOpen(handle)) return;
      forgetNativeWindow(video, handle.pictureInPictureWindow);
    } else {
      if (isPictureInPictureHandleOpen(handle)) return;
      if (webKitHandles.get(video) === handle) webKitHandles.delete(video);
    }
    video.removeEventListener(eventName, onPresentationChanged);
    onClosed();
  };
  video.addEventListener(eventName, onPresentationChanged);
  return () => video.removeEventListener(eventName, onPresentationChanged);
};

export const watchNativePictureInPicture = (
  video: HTMLVideoElement,
  onEntered: (handle: NativePictureInPictureHandle) => void,
  onRetiredEntry: (handle: NativePictureInPictureHandle) => void
): ((closeLateEntry?: boolean) => void) => {
  nativeWatchers.get(video)?.();
  let entered: ((handle: NativePictureInPictureHandle) => void) | null = onEntered;
  const deliver = (handle: NativePictureInPictureHandle) => {
    if (entered) entered(handle);
    else onRetiredEntry(handle);
  };
  const onStandardEnter = (event: Event) => {
    if (
      video.ownerDocument.pictureInPictureElement !== video ||
      !isNativePictureInPictureEvent(event)
    )
      return;
    const { pictureInPictureWindow } = event;
    if (closedNativeWindows.has(pictureInPictureWindow)) return;
    nativeWindows.set(video, pictureInPictureWindow);
    deliver({ mode: "native", api: "standard", video, pictureInPictureWindow });
  };
  const onStandardLeave = (event: Event) => {
    if (isNativePictureInPictureEvent(event)) {
      forgetNativeWindow(video, event.pictureInPictureWindow);
    }
  };
  const onWebKitModeChanged = () => {
    if (!isWebKitVideo(video)) return;
    if (video.webkitPresentationMode !== "picture-in-picture") {
      webKitHandles.delete(video);
    } else if (video.ownerDocument.pictureInPictureElement !== video) {
      deliver(webKitHandleFor(video));
    }
  };
  video.addEventListener("enterpictureinpicture", onStandardEnter);
  video.addEventListener("leavepictureinpicture", onStandardLeave);
  video.addEventListener("webkitpresentationmodechanged", onWebKitModeChanged);
  const remove = () => {
    video.removeEventListener("enterpictureinpicture", onStandardEnter);
    video.removeEventListener("leavepictureinpicture", onStandardLeave);
    video.removeEventListener("webkitpresentationmodechanged", onWebKitModeChanged);
    if (nativeWatchers.get(video) === remove) nativeWatchers.delete(video);
  };
  nativeWatchers.set(video, remove);
  return (closeLateEntry = false) => {
    if (nativeWatchers.get(video) !== remove) return;
    // The browser may have started an automatic entry before the call was removed.
    // Keep the element-local callback until a new registration takes over or the element dies.
    // The lifecycle still owns any late handle and can retry a refused exit.
    entered = null;
    if (!closeLateEntry) remove();
  };
};

export const supportsNativeAutoPictureInPicture = (
  video: HTMLVideoElement | null
): video is HTMLVideoElement & { autoPictureInPicture: boolean } =>
  video !== null &&
  "autoPictureInPicture" in video &&
  typeof video.autoPictureInPicture === "boolean";

export const enableNativeAutoPictureInPicture = (video: HTMLVideoElement): (() => void) => {
  if (!supportsNativeAutoPictureInPicture(video)) return () => undefined;
  const owner = Symbol();
  try {
    video.autoPictureInPicture = true;
    autoOwners.set(video, owner);
  } catch {
    return () => undefined;
  }
  return () => {
    if (autoOwners.get(video) !== owner) return;
    autoOwners.delete(video);
    try {
      video.autoPictureInPicture = false;
    } catch {
      // A detached source may no longer accept presentation preferences.
    }
  };
};
