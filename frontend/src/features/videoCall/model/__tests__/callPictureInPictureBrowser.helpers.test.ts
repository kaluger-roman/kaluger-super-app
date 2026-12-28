// @vitest-isolate: browser API property overrides
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  CallPictureInPictureHandle,
  NativePictureInPictureHandle,
  WebKitPresentationMode,
} from "../callPictureInPicture.types";
import {
  closePictureInPictureHandle,
  enableNativeAutoPictureInPicture,
  getPictureInPictureCapability,
  isNativePictureInPictureReady,
  isPictureInPictureHandleOpen,
  isSamePictureInPictureHandle,
  requestPictureInPicture,
  watchNativePictureInPicture,
  watchPictureInPictureClosed,
} from "../callPictureInPictureBrowser.helpers";
import { createFakeStream, createFakeTrack } from "./fakeWebrtc";

const restoreProperties: Array<() => void> = [];

const defineBrowserProperty = (target: object, key: string, value: unknown) => {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  restoreProperties.push(() => {
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  });
  Object.defineProperty(target, key, { value, writable: true, configurable: true });
};

const makeDocumentWindow = () => {
  const target = Object.assign(new EventTarget(), { closed: false, close: vi.fn() });
  target.close.mockImplementation(() => {
    target.closed = true;
    target.dispatchEvent(new Event("pagehide"));
  });
  return { target, pipWindow: target as unknown as Window };
};

const makeNativeWindow = (): PictureInPictureWindow =>
  Object.assign(new EventTarget(), { width: 320, height: 240, onresize: null });

const standardEvent = (type: string, pictureInPictureWindow: PictureInPictureWindow) =>
  Object.assign(new Event(type), { pictureInPictureWindow });

const readyVideo = () => {
  const video = document.createElement("video");
  const stream = createFakeStream(["video"]);
  const fakeTrack = stream.getVideoTracks()[0];
  const track = fakeTrack as unknown as MediaStreamTrack;
  Object.defineProperties(video, {
    srcObject: { value: stream, writable: true, configurable: true },
    readyState: { value: 2, writable: true, configurable: true },
    paused: { value: false, writable: true, configurable: true },
    videoWidth: { value: 1280, writable: true, configurable: true },
    videoHeight: { value: 720, writable: true, configurable: true },
  });
  return { video, track, fakeTrack };
};

const standardBrowser = () => {
  defineBrowserProperty(document, "pictureInPictureEnabled", true);
  defineBrowserProperty(document, "pictureInPictureElement", null);
  const activate = (video: HTMLVideoElement | null) => {
    Object.defineProperty(document, "pictureInPictureElement", { value: video });
  };
  const exitPictureInPicture = vi.fn(async () => activate(null));
  defineBrowserProperty(document, "exitPictureInPicture", exitPictureInPicture);
  return { activate, exitPictureInPicture };
};

const standardVideo = () => {
  const { video, track, fakeTrack } = readyVideo();
  const browser = standardBrowser();
  const pipWindow = makeNativeWindow();
  const request = vi.fn(async () => {
    browser.activate(video);
    return pipWindow;
  });
  Object.defineProperty(video, "requestPictureInPicture", { value: request });
  return { video, track, fakeTrack, pipWindow, request, ...browser };
};

const webKitVideo = (video = readyVideo().video) => {
  const modeChanged = (mode: WebKitPresentationMode) => {
    Object.defineProperty(video, "webkitPresentationMode", { value: mode });
    video.dispatchEvent(new Event("webkitpresentationmodechanged"));
  };
  const supports = vi.fn(() => true);
  const setMode = vi.fn(modeChanged);
  Object.defineProperties(video, {
    webkitPresentationMode: { value: "inline", configurable: true },
    webkitSupportsPresentationMode: { value: supports },
    webkitSetPresentationMode: { value: setMode },
  });
  return { video, setMode, supports, modeChanged };
};

afterEach(() => {
  restoreProperties.reverse().forEach((restore) => restore());
  restoreProperties.length = 0;
});

describe("browser picture-in-picture capability and request", () => {
  it("should open a document window without waiting for media, synchronously requesting inside the action", async () => {
    const { video, track, request } = standardVideo();
    const { pipWindow } = makeDocumentWindow();
    const requestWindow = vi.fn(async () => pipWindow);
    defineBrowserProperty(window, "documentPictureInPicture", { requestWindow });

    expect(getPictureInPictureCapability(window, null)).toBe("document");
    const opening = requestPictureInPicture(window, video, track);

    expect(requestWindow).toHaveBeenCalledWith({ width: 480, height: 270 });
    expect(request).not.toHaveBeenCalled();
    expect(await opening).toEqual({ mode: "document", window: pipWindow });
    expect(await requestPictureInPicture(window, null, null)).toEqual({
      mode: "document",
      window: pipWindow,
    });
  });

  it("should report a denied document request without a later native request", async () => {
    const { video, track, request } = standardVideo();
    const denied = new DOMException("User activation is required", "NotAllowedError");
    const requestWindow = vi.fn().mockRejectedValue(denied);
    defineBrowserProperty(window, "documentPictureInPicture", { requestWindow });

    const opening = requestPictureInPicture(window, video, track);
    expect(requestWindow).toHaveBeenCalledTimes(1);
    await expect(opening).rejects.toBe(denied);
    expect(request).not.toHaveBeenCalled();
  });

  it("should leave an existing unrelated document or video picture-in-picture window alone", async () => {
    const { target, pipWindow } = makeDocumentWindow();
    const requestWindow = vi.fn();
    defineBrowserProperty(window, "documentPictureInPicture", { requestWindow, window: pipWindow });

    await expect(requestPictureInPicture(window, null, null)).rejects.toMatchObject({
      name: "InvalidStateError",
    });
    expect(requestWindow).not.toHaveBeenCalled();
    expect(target.close).not.toHaveBeenCalled();

    Reflect.deleteProperty(window, "documentPictureInPicture");
    const { video, track, activate, request, exitPictureInPicture } = standardVideo();
    activate(document.createElement("video"));
    await expect(requestPictureInPicture(window, video, track)).rejects.toMatchObject({
      name: "InvalidStateError",
    });
    expect(request).not.toHaveBeenCalled();
    expect(exitPictureInPicture).not.toHaveBeenCalled();
  });

  it("should stay unavailable if the browser provides no picture-in-picture API", async () => {
    const { video, track } = readyVideo();

    expect(getPictureInPictureCapability(window, video)).toBe("unavailable");
    await expect(requestPictureInPicture(window, video, track)).rejects.toMatchObject({
      name: "NotSupportedError",
    });
    expect(enableNativeAutoPictureInPicture(video)).not.toThrow();
    expect("autoPictureInPicture" in video).toBe(false);
  });

  it("should require an actual current live frame for native video picture-in-picture", async () => {
    const { video, track, fakeTrack, request } = standardVideo();
    expect(getPictureInPictureCapability(window, video)).toBe("native");
    expect(isNativePictureInPictureReady(video, track)).toBe(true);
    Object.defineProperty(video, "paused", { value: true });
    expect(isNativePictureInPictureReady(video, track)).toBe(false);
    await expect(requestPictureInPicture(window, video, track)).rejects.toMatchObject({
      name: "InvalidStateError",
    });
    Object.defineProperty(video, "paused", { value: false });
    expect(isNativePictureInPictureReady(video, null)).toBe(false);
    const replacement = createFakeTrack("video") as unknown as MediaStreamTrack;
    expect(isNativePictureInPictureReady(video, replacement)).toBe(false);

    fakeTrack.muted = true;
    expect(isNativePictureInPictureReady(video, track)).toBe(false);
    await expect(requestPictureInPicture(window, video, track)).rejects.toMatchObject({
      name: "InvalidStateError",
    });
    expect(request).not.toHaveBeenCalled();
    fakeTrack.muted = false;
    fakeTrack.enabled = false;
    expect(isNativePictureInPictureReady(video, track)).toBe(false);
    fakeTrack.enabled = true;
    fakeTrack.readyState = "ended";
    expect(isNativePictureInPictureReady(video, track)).toBe(false);
    fakeTrack.readyState = "live";
    Object.defineProperty(video, "readyState", { value: 1 });
    expect(isNativePictureInPictureReady(video, track)).toBe(false);
    Object.defineProperty(video, "readyState", { value: 2 });
    Object.defineProperty(video, "videoWidth", { value: 0 });
    expect(isNativePictureInPictureReady(video, track)).toBe(false);
  });

  it("should request the standard video API synchronously and never retry with WebKit after a rejection", async () => {
    const { video, track, request } = standardVideo();
    const { setMode } = webKitVideo(video);
    const denied = new DOMException("Permission denied", "NotAllowedError");
    request.mockRejectedValueOnce(denied);

    const opening = requestPictureInPicture(window, video, track);
    expect(request).toHaveBeenCalledTimes(1);
    await expect(opening).rejects.toBe(denied);
    expect(setMode).not.toHaveBeenCalled();
  });

  it("should respect an explicitly disabled standard API without using legacy presentation as a bypass", async () => {
    const { video, track, request } = standardVideo();
    const { setMode } = webKitVideo(video);
    Object.defineProperty(document, "pictureInPictureEnabled", { value: false });

    expect(getPictureInPictureCapability(window, video)).toBe("unavailable");
    await expect(requestPictureInPicture(window, video, track)).rejects.toMatchObject({
      name: "NotSupportedError",
    });
    expect(request).not.toHaveBeenCalled();
    expect(setMode).not.toHaveBeenCalled();
  });

  it("should prefer available WebKit presentation mode when the standard API is unavailable", async () => {
    const { video, track } = readyVideo();
    const { setMode, supports } = webKitVideo(video);
    supports.mockReturnValueOnce(false);
    expect(getPictureInPictureCapability(window, video)).toBe("unavailable");
    expect(getPictureInPictureCapability(window, video)).toBe("native");

    const opening = requestPictureInPicture(window, video, track);
    expect(setMode).toHaveBeenCalledWith("picture-in-picture");
    const handle = await opening;
    expect(handle).toEqual({ mode: "native", api: "webkit", video });
    expect(isPictureInPictureHandleOpen(handle)).toBe(true);
    expect(await closePictureInPictureHandle(handle)).toBe(true);
    expect(setMode).toHaveBeenLastCalledWith("inline");
  });

  it("should wait for legacy mode changes and settle a silently denied request", async () => {
    vi.useFakeTimers();
    const { video, track } = readyVideo();
    const { setMode, modeChanged } = webKitVideo(video);
    setMode.mockImplementation(() => undefined);

    const opening = requestPictureInPicture(window, video, track);
    expect(setMode).toHaveBeenCalledWith("picture-in-picture");
    modeChanged("picture-in-picture");
    const handle = await opening;
    const closing = closePictureInPictureHandle(handle);
    modeChanged("inline");
    expect(await closing).toBe(true);

    const denied = requestPictureInPicture(window, video, track).catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await denied).toMatchObject({ name: "NotAllowedError" });
  });
});

describe("picture-in-picture window identity and lifecycle", () => {
  it("should close only the given document window and observe its departure", async () => {
    const first = makeDocumentWindow();
    const second = makeDocumentWindow();
    const firstHandle: CallPictureInPictureHandle = { mode: "document", window: first.pipWindow };
    const secondHandle: CallPictureInPictureHandle = { mode: "document", window: second.pipWindow };
    const onClosed = vi.fn();
    const dispose = watchPictureInPictureClosed(firstHandle, onClosed);

    expect(isSamePictureInPictureHandle(firstHandle, secondHandle)).toBe(false);
    expect(await closePictureInPictureHandle(firstHandle)).toBe(true);
    expect(first.target.close).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(isPictureInPictureHandleOpen(secondHandle)).toBe(true);
    expect(second.target.close).not.toHaveBeenCalled();
    dispose();
  });

  it("should observe browser entry and departure of a native window only for the registered video", async () => {
    const { video, activate, pipWindow } = standardVideo();
    const otherVideo = document.createElement("video");
    const entered = vi.fn();
    const disposeNative = watchNativePictureInPicture(video, entered, vi.fn());
    activate(otherVideo);
    video.dispatchEvent(standardEvent("enterpictureinpicture", pipWindow));
    expect(entered).not.toHaveBeenCalled();

    activate(video);
    video.dispatchEvent(standardEvent("enterpictureinpicture", pipWindow));
    const handle: CallPictureInPictureHandle = {
      mode: "native",
      api: "standard",
      video,
      pictureInPictureWindow: pipWindow,
    };
    expect(entered).toHaveBeenCalledWith(handle);
    expect(isPictureInPictureHandleOpen(handle)).toBe(true);
    const closed = vi.fn();
    const disposeClosed = watchPictureInPictureClosed(handle, closed);

    video.dispatchEvent(standardEvent("leavepictureinpicture", makeNativeWindow()));
    expect(closed).not.toHaveBeenCalled();
    activate(null);
    video.dispatchEvent(standardEvent("leavepictureinpicture", pipWindow));
    expect(closed).toHaveBeenCalledTimes(1);
    expect(isPictureInPictureHandleOpen(handle)).toBe(false);
    disposeClosed();
    disposeNative();
    activate(video);
    video.dispatchEvent(standardEvent("enterpictureinpicture", makeNativeWindow()));
    expect(entered).toHaveBeenCalledTimes(1);
  });

  it("should forward late entry of a retired video for lifecycle-owned closing", () => {
    const { video, activate, pipWindow } = standardVideo();
    const entered = vi.fn();
    const retired = vi.fn();
    const dispose = watchNativePictureInPicture(video, entered, retired);
    dispose(true);
    activate(video);
    video.dispatchEvent(standardEvent("enterpictureinpicture", pipWindow));
    expect(retired).toHaveBeenCalledWith({
      mode: "native",
      api: "standard",
      video,
      pictureInPictureWindow: pipWindow,
    });
    expect(entered).not.toHaveBeenCalled();
    dispose();
  });

  it("should preserve a newer native window on the same video when the old request and its events arrive late", async () => {
    const { video, track, activate, pipWindow, request, exitPictureInPicture } = standardVideo();
    const newWindow = makeNativeWindow();
    let resolveRequest = (_value: PictureInPictureWindow) => undefined;
    request.mockImplementationOnce(
      () =>
        new Promise<PictureInPictureWindow>((resolve) => {
          resolveRequest = (value) => {
            resolve(value);
            return undefined;
          };
        })
    );
    const entered = vi.fn();
    const dispose = watchNativePictureInPicture(video, entered, vi.fn());
    const oldRequest = requestPictureInPicture(window, video, track);
    activate(video);
    video.dispatchEvent(standardEvent("enterpictureinpicture", pipWindow));
    activate(null);
    video.dispatchEvent(standardEvent("leavepictureinpicture", pipWindow));
    activate(video);
    video.dispatchEvent(standardEvent("enterpictureinpicture", newWindow));
    resolveRequest(pipWindow);
    const oldHandle = await oldRequest;
    const newHandle: CallPictureInPictureHandle = {
      mode: "native",
      api: "standard",
      video,
      pictureInPictureWindow: newWindow,
    };
    expect(isSamePictureInPictureHandle(oldHandle, newHandle)).toBe(false);
    expect(await closePictureInPictureHandle(oldHandle)).toBe(true);
    expect(exitPictureInPicture).not.toHaveBeenCalled();
    video.dispatchEvent(standardEvent("enterpictureinpicture", pipWindow));
    video.dispatchEvent(standardEvent("leavepictureinpicture", pipWindow));
    expect(entered).toHaveBeenCalledTimes(2);
    expect(isPictureInPictureHandleOpen(newHandle)).toBe(true);
    expect(await closePictureInPictureHandle(newHandle)).toBe(true);
    expect(exitPictureInPicture).toHaveBeenCalledTimes(1);
    dispose();
  });

  it("should close the standard handle only while its video is the active picture-in-picture element", async () => {
    const { video, track, activate, pipWindow, exitPictureInPicture, request } = standardVideo();
    const opening = requestPictureInPicture(window, video, track);
    expect(request).toHaveBeenCalledTimes(1);
    const handle = await opening;
    expect(handle).toEqual({
      mode: "native",
      api: "standard",
      video,
      pictureInPictureWindow: pipWindow,
    });
    expect(isPictureInPictureHandleOpen(handle)).toBe(true);
    activate(document.createElement("video"));
    expect(await closePictureInPictureHandle(handle)).toBe(true);
    expect(exitPictureInPicture).not.toHaveBeenCalled();
  });

  it("should keep the native handle active if the browser rejects exit", async () => {
    const { video, track, exitPictureInPicture } = standardVideo();
    const handle = await requestPictureInPicture(window, video, track);
    exitPictureInPicture.mockRejectedValueOnce(new DOMException("Exit is blocked"));

    expect(await closePictureInPictureHandle(handle)).toBe(false);
    expect(isPictureInPictureHandleOpen(handle)).toBe(true);
    expect(await closePictureInPictureHandle(handle)).toBe(true);
  });

  it("should recognize WebKit browser entry and departure and ignore other presentation changes", () => {
    const { video, modeChanged } = webKitVideo();
    const entered = vi.fn<(handle: NativePictureInPictureHandle) => void>();
    const dispose = watchNativePictureInPicture(video, entered, vi.fn());
    modeChanged("fullscreen");
    expect(entered).not.toHaveBeenCalled();
    modeChanged("picture-in-picture");
    expect(entered).toHaveBeenCalledWith({ mode: "native", api: "webkit", video });
    const handle = entered.mock.calls[0][0];
    const closed = vi.fn();
    const disposeClosed = watchPictureInPictureClosed(handle, closed);
    modeChanged("picture-in-picture");
    expect(closed).not.toHaveBeenCalled();
    modeChanged("inline");
    expect(closed).toHaveBeenCalledTimes(1);
    disposeClosed();
    dispose();
    modeChanged("picture-in-picture");
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("should not close a newer WebKit presentation of the same video using an older handle", async () => {
    const { video, track } = readyVideo();
    const { setMode } = webKitVideo(video);
    const entered = vi.fn<(handle: NativePictureInPictureHandle) => void>();
    const dispose = watchNativePictureInPicture(video, entered, vi.fn());
    const first = await requestPictureInPicture(window, video, track);
    expect(entered.mock.calls[0][0]).toBe(first);
    expect(await closePictureInPictureHandle(first)).toBe(true);

    const second = await requestPictureInPicture(window, video, track);
    expect(entered.mock.calls[1][0]).toBe(second);
    expect(isSamePictureInPictureHandle(first, second)).toBe(false);
    expect(await closePictureInPictureHandle(first)).toBe(true);
    expect(setMode).toHaveBeenCalledTimes(3);
    expect(isPictureInPictureHandleOpen(second)).toBe(true);
    expect(await closePictureInPictureHandle(second)).toBe(true);
    dispose();
  });
});

describe("native browser automatic picture-in-picture", () => {
  it("should enable the supported attribute and restore it without touching other videos", () => {
    const older = document.createElement("video");
    const newer = document.createElement("video");
    Object.defineProperty(older, "autoPictureInPicture", { value: false, writable: true });
    Object.defineProperty(newer, "autoPictureInPicture", { value: false, writable: true });
    const undoOld = enableNativeAutoPictureInPicture(older);
    const undoNew = enableNativeAutoPictureInPicture(newer);

    expect(older).toHaveProperty("autoPictureInPicture", true);
    expect(newer).toHaveProperty("autoPictureInPicture", true);
    undoOld();
    expect(older).toHaveProperty("autoPictureInPicture", false);
    expect(newer).toHaveProperty("autoPictureInPicture", true);
    undoNew();
    expect(newer).toHaveProperty("autoPictureInPicture", false);
  });

  it("should keep a newer registration for the same video enabled when older cleanup runs", () => {
    const video = document.createElement("video");
    Object.defineProperty(video, "autoPictureInPicture", { value: false, writable: true });
    const undoOld = enableNativeAutoPictureInPicture(video);
    const undoNew = enableNativeAutoPictureInPicture(video);

    undoOld();
    expect(video).toHaveProperty("autoPictureInPicture", true);
    undoNew();
    expect(video).toHaveProperty("autoPictureInPicture", false);
  });
});
