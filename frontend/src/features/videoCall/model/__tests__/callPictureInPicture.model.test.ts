import { allSettled, createWatch, fork } from "effector";
import type { Scope } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CallPhase } from "../call.types";
import type { WebKitPresentationMode } from "../callPictureInPicture.types";
import { NATIVE_SOURCE_SWITCH_TIMEOUT_MS } from "../callPictureInPictureState.constants";
import type { PictureInPictureOwner } from "../callPictureInPictureState.types";
import { LOCAL_GRACE_TIMEOUT_MS } from "../callResume.constants";
import {
  callFullscreenModel,
  callModel,
  callPictureInPictureMediaModel,
  callPictureInPictureLifecycleModel as pipLifecycleModel,
  callPictureInPictureModel as pipModel,
  callZoomModel,
} from "../index";
import { setWebRtcAdapter } from "../webrtc.helpers";
import { installTransport, resetCallFlow, settleMicrotasks } from "./callFlow";
import {
  createPictureInPictureWindow,
  deferredWindow,
  installDocumentPictureInPicture,
  installNativePictureInPicture,
} from "./fakePictureInPicture";
import { createFakeAdapter, createFakeStream, setTrackMutedBySystem } from "./fakeWebrtc";

const callScope = (phase: CallPhase = "active", callId = "call-1") =>
  fork({
    values: [
      [callModel.$callId, callId],
      [callModel.$callRole, "tutor"],
      [callModel.$callPhase, phase],
      [callFullscreenModel.$isFullscreen, true],
      [callZoomModel.$zoom, { scale: 2, offsetX: 30, offsetY: 0 }],
    ],
  });

const mount = async (scope: Scope, opener: Window, callId = "call-1") => {
  const owner: PictureInPictureOwner = { callId, opener };
  await allSettled(pipModel.hostMounted, { scope, params: owner });
  return owner;
};

const open = (scope: Scope, owner: PictureInPictureOwner) =>
  allSettled(pipLifecycleModel.openRequested, { scope, params: owner });
const end = (scope: Scope, callId = "call-1") =>
  allSettled(callModel.callTerminated, {
    scope,
    params: { address: { callId, role: "tutor" }, signal: null },
  });

let openerFrame: ReturnType<typeof createPictureInPictureWindow>;
let browser: ReturnType<typeof installDocumentPictureInPicture>;

beforeEach(() => {
  setWebRtcAdapter({ ...createFakeAdapter(), createMediaStream: () => new MediaStream() });
  installTransport();
  openerFrame = createPictureInPictureWindow();
  browser = installDocumentPictureInPicture(openerFrame.window);
});
afterEach(() => {
  vi.useRealTimers();
  browser.dispose();
  openerFrame.dispose();
  resetCallFlow();
  vi.restoreAllMocks();
});

describe("call Picture-in-Picture lifecycle", () => {
  it.each<CallPhase>(["idle", "incoming", "outgoing"])(
    "does not request a floating window in %s",
    async (phase) => {
      const scope = callScope(phase);
      const owner = await mount(scope, openerFrame.window);
      await open(scope, owner);
      expect(browser.request).not.toHaveBeenCalled();
      expect(scope.getState(pipModel.$owner)).toBeNull();
    }
  );

  it("requests a single window synchronously while connecting, and keeps it open while the opener is initially visible", async () => {
    const scope = callScope("connecting");
    const owner = await mount(scope, openerFrame.window);
    const pending = deferredWindow();
    browser.request.mockReturnValueOnce(pending.promise);
    const first = open(scope, owner);
    const duplicate = open(scope, owner);
    expect(browser.request).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("opening");
    const resource = browser.create();
    pending.finish(resource.window);
    await Promise.all([first, duplicate]);
    browser.visibility(true);
    browser.focusChanged(true);
    expect(scope.getState(pipLifecycleModel.$openWindow)?.handle).toMatchObject({
      mode: "document",
      window: resource.window,
    });
    expect(resource.close).not.toHaveBeenCalled();
    await end(scope);
    expect(resource.close).toHaveBeenCalledTimes(1);
  });

  it("closes only its own late window after termination and waits for it before another request", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    const deferred = deferredWindow();
    browser.request.mockReturnValueOnce(deferred.promise);
    const oldOpen = open(scope, owner);
    const ending = end(scope);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closing");
    const newCall = allSettled(callModel.$callId, { scope, params: "call-2" });
    const newRole = allSettled(callModel.$callRole, { scope, params: "tutor" });
    const accepted = allSettled(callModel.$callPhase, { scope, params: "connecting" });
    const owner2 = { callId: "call-2", opener: openerFrame.window };
    const mounting = allSettled(pipModel.hostMounted, { scope, params: owner2 });
    const blocked = open(scope, owner2);
    expect(browser.request).toHaveBeenCalledTimes(1);
    const oldWindow = browser.create();
    deferred.finish(oldWindow.window);
    await Promise.all([oldOpen, ending, newCall, newRole, accepted, mounting, blocked]);
    expect(oldWindow.close).toHaveBeenCalledTimes(1);
    await open(scope, owner2);
    const newWindow = browser.current;
    expect(newWindow?.window).not.toBe(oldWindow.window);
    oldWindow.window.dispatchEvent(new Event("pagehide"));
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    expect(newWindow?.close).not.toHaveBeenCalled();
    await end(scope, "call-2");
  });

  it("returns from a real visibility departure without ending the call or changing its fullscreen and zoom", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    await open(scope, owner);
    const resource = browser.current;
    browser.visibility(false);
    browser.visibility(true);
    await settleMicrotasks();
    expect(resource?.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    expect(scope.getState(callFullscreenModel.$isFullscreen)).toBe(true);
    expect(scope.getState(callZoomModel.$zoom)).toEqual({ scale: 2, offsetX: 30, offsetY: 0 });
    await open(scope, owner);
    const ticket = scope.getState(pipLifecycleModel.$openWindow)?.ticket;
    if (!ticket) throw new Error("Expected a second window");
    await allSettled(pipLifecycleModel.returnRequested, { scope, params: ticket });
    expect(browser.focus).toHaveBeenCalledTimes(1);
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await end(scope);
  });

  it("permits browser-driven auto entry again only after a new departure or manual entry", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    browser.visibility(false);
    browser.sessionHandlers.get("enterpictureinpicture")?.({
      enterPictureInPictureReason: "contentoccluded",
    });
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    const stale = browser.sessionHandlers.get("hangup");
    browser.current?.close();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    browser.sessionHandlers.get("enterpictureinpicture")?.({
      enterPictureInPictureReason: "contentoccluded",
    });
    expect(browser.request).toHaveBeenCalledTimes(1);
    browser.visibility(true);
    browser.visibility(false);
    browser.sessionHandlers.get("enterpictureinpicture")?.({
      enterPictureInPictureReason: "contentoccluded",
    });
    await settleMicrotasks();
    expect(browser.request).toHaveBeenCalledTimes(2);
    stale?.({});
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    browser.current?.close();
    await open(scope, owner);
    expect(browser.request).toHaveBeenCalledTimes(3);
    await end(scope);
  });

  it("ignores an automatic entry delivered after returning, while accepting a manual system request without a reason", async () => {
    const scope = callScope();
    await mount(scope, openerFrame.window);
    const enter = () => browser.sessionHandlers.get("enterpictureinpicture");
    browser.visibility(false);
    browser.visibility(true);
    enter()?.({ enterPictureInPictureReason: "contentoccluded" });
    await settleMicrotasks();
    expect(browser.request).not.toHaveBeenCalled();
    enter()?.({});
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    browser.current?.close();
    enter()?.({});
    await settleMicrotasks();
    expect(browser.request).toHaveBeenCalledTimes(2);
    await end(scope);
  });

  it("closes automatic PiP on the first focus return when the call was accepted in an already unfocused window", async () => {
    const scope = callScope();
    browser.focusChanged(false);
    await mount(scope, openerFrame.window);
    browser.sessionHandlers.get("enterpictureinpicture")?.({
      enterPictureInPictureReason: "contentoccluded",
    });
    await settleMicrotasks();
    const resource = browser.current;
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    browser.focusChanged(true);
    await settleMicrotasks();
    expect(resource?.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await end(scope);
  });

  it("does not suppress the next departure when an older cancelled opening finishes", async () => {
    const scope = callScope();
    await mount(scope, openerFrame.window);
    const pending = deferredWindow();
    browser.request.mockReturnValueOnce(pending.promise);
    const enter = () =>
      browser.sessionHandlers.get("enterpictureinpicture")?.({
        enterPictureInPictureReason: "contentoccluded",
      });
    browser.visibility(false);
    enter();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("opening");
    browser.visibility(true);
    browser.visibility(false);
    const old = browser.create();
    pending.finish(old.window);
    await settleMicrotasks();
    expect(old.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    enter();
    await settleMicrotasks();
    expect(browser.request).toHaveBeenCalledTimes(2);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await end(scope);
  });

  it("keeps a dismissed window closed through blur and visibility events of the same departure", async () => {
    const scope = callScope();
    await mount(scope, openerFrame.window);
    const enter = () =>
      browser.sessionHandlers.get("enterpictureinpicture")?.({
        enterPictureInPictureReason: "contentoccluded",
      });
    browser.focusChanged(false);
    enter();
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    browser.current?.close();
    browser.visibility(false);
    enter();
    await settleMicrotasks();
    expect(browser.request).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    await end(scope);
  });

  it("shows a refusal without ending the call and supports a later manual retry", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    browser.request.mockRejectedValueOnce(new DOMException("Rejected", "NotAllowedError"));
    await open(scope, owner);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(pipLifecycleModel.$errorText)).toContain("Не удалось открыть");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await open(scope, owner);
    expect(scope.getState(pipLifecycleModel.$errorText)).toBeNull();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await end(scope);
  });

  it("clears the previous manual refusal after a successful automatic opening", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    browser.request.mockRejectedValueOnce(new DOMException("Rejected", "NotAllowedError"));
    await open(scope, owner);
    expect(scope.getState(pipLifecycleModel.$errorText)).toContain("Не удалось открыть");
    browser.visibility(false);
    browser.sessionHandlers.get("enterpictureinpicture")?.({
      enterPictureInPictureReason: "contentoccluded",
    });
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    expect(scope.getState(pipLifecycleModel.$errorText)).toBeNull();
    await end(scope);
  });

  it("guards controls by the current window and media readiness, and removes previous media actions on close", async () => {
    const scope = callScope("connecting");
    const owner = await mount(scope, openerFrame.window);
    const toggleMic = vi.fn();
    const toggleCamera = vi.fn();
    const unwatchMic = createWatch({ unit: callModel.toggleMic, scope, fn: toggleMic });
    const unwatchCamera = createWatch({ unit: callModel.toggleCamera, scope, fn: toggleCamera });
    await open(scope, owner);
    const ticket = scope.getState(pipLifecycleModel.$openWindow)?.ticket;
    if (!ticket) throw new Error("Expected a window");
    await allSettled(pipLifecycleModel.actionRequested, {
      scope,
      params: { ticket, action: "mic" },
    });
    expect(toggleMic).not.toHaveBeenCalled();
    const local = createFakeStream() as unknown as MediaStream;
    const remote = createFakeStream() as unknown as MediaStream;
    await allSettled(callModel.localMediaAttached, {
      scope,
      params: { localStream: local, remoteStream: remote },
    });
    browser.sessionHandlers.get("togglemicrophone")?.({});
    await settleMicrotasks();
    expect(toggleMic).toHaveBeenCalledTimes(1);
    const stale = browser.sessionHandlers.get("togglecamera");
    browser.current?.close();
    expect(browser.sessionHandlers.has("togglecamera")).toBe(false);
    await open(scope, owner);
    await allSettled(pipLifecycleModel.actionRequested, {
      scope,
      params: { ticket, action: "camera" },
    });
    stale?.({});
    expect(toggleCamera).not.toHaveBeenCalled();
    browser.sessionHandlers.get("togglecamera")?.({});
    await settleMicrotasks();
    expect(toggleCamera).toHaveBeenCalledTimes(1);
    browser.sessionHandlers.get("hangup")?.({});
    await settleMicrotasks();
    expect(scope.getState(callModel.$callPhase)).toBe("idle");
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    unwatchMic();
    unwatchCamera();
  });

  it("isolates the owner and actions between scopes and closes the resource when its host unmounts", async () => {
    const scope = callScope();
    const otherScope = callScope();
    const owner = await mount(scope, openerFrame.window);
    await open(scope, owner);
    expect(otherScope.getState(pipLifecycleModel.$status)).toBe("closed");
    await allSettled(pipModel.hostUnmounted, { scope: otherScope, params: owner });
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await allSettled(pipModel.hostUnmounted, { scope, params: owner });
    expect(browser.current?.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    expect(scope.getState(pipModel.$owner)).toBeNull();
    await end(scope);
  });

  it("keeps the active window during a lost socket's grace period and closes it when timeout ends the call", async () => {
    vi.useFakeTimers();
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    await open(scope, owner);
    const resource = browser.current;
    const lost = allSettled(callModel.transportDisconnected, { scope, params: "tutor" });
    await vi.advanceTimersByTimeAsync(LOCAL_GRACE_TIMEOUT_MS - 1);
    expect(resource?.close).not.toHaveBeenCalled();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await vi.advanceTimersByTimeAsync(1);
    await vi.runOnlyPendingTimersAsync();
    await lost;
    expect(resource?.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("idle");
  });

  it("closes a pending window when a real return happens before the browser resolves it", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    const pending = deferredWindow();
    browser.request.mockReturnValueOnce(pending.promise);
    const opening = open(scope, owner);
    browser.visibility(false);
    browser.visibility(true);
    const resource = browser.create();
    pending.finish(resource.window);
    await opening;
    expect(resource.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await end(scope);
  });

  it("cancels a pending manual window on returning focus to the visible main window", async () => {
    const scope = callScope();
    const owner = await mount(scope, openerFrame.window);
    const pending = deferredWindow();
    browser.request.mockReturnValueOnce(pending.promise);
    const opening = open(scope, owner);
    browser.focusChanged(false);
    browser.focusChanged(true);
    const resource = browser.create();
    pending.finish(resource.window);
    await opening;
    expect(resource.close).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await end(scope);
  });
});

const nativeCall = async () => {
  Object.defineProperty(openerFrame.window, "documentPictureInPicture", {
    configurable: true,
    value: undefined,
  });
  const document = openerFrame.window.document;
  const scope = callScope();
  const owner = await mount(scope, openerFrame.window);
  const peer = createFakeStream();
  const local = createFakeStream();
  await allSettled(callModel.localMediaAttached, {
    scope,
    params: {
      localStream: local as unknown as MediaStream,
      remoteStream: peer as unknown as MediaStream,
    },
  });
  const video = document.createElement("video");
  video.srcObject = scope.getState(callPictureInPictureMediaModel.$peerTile).stream;
  const native = installNativePictureInPicture(video);
  const registration = { callId: "call-1", video };
  await allSettled(pipModel.peerVideoMounted, { scope, params: registration });
  return { scope, owner, video, registration, native, currentTrack: peer.getVideoTracks()[0] };
};

describe("native Picture-in-Picture lifecycle", () => {
  it("keeps an open native window on the registered stage while switching to the incoming display and back", async () => {
    const { scope, owner, video, native, currentTrack } = await nativeCall();
    await open(scope, owner);
    const original = native.current;
    vi.useFakeTimers();
    const screen = createFakeStream(["video"]);
    const state = {
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: true,
      screenSharingSeparate: true,
    };
    await allSettled(callModel.peerMediaStateChanged, { scope, params: state });
    expect(native.current).toBe(original);
    const toScreen = allSettled(callModel.$remoteScreenStream, {
      scope,
      params: screen as unknown as MediaStream,
    });
    await vi.advanceTimersByTimeAsync(0);
    const display = scope.getState(callPictureInPictureMediaModel.$nativePeerTile);
    expect(display.videoTrack).toBe(screen.getVideoTracks()[0]);
    Object.defineProperty(video, "readyState", { value: 0 });
    video.dispatchEvent(new Event("emptied"));
    expect(native.current).toBe(original);
    video.srcObject = display.stream;
    Object.defineProperty(video, "readyState", { value: 1 });
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(native.current).toBe(original);
    expect(native.exit).not.toHaveBeenCalled();
    Object.defineProperty(video, "readyState", { value: 3 });
    video.dispatchEvent(new Event("playing"));
    expect(native.current).toBe(original);
    const toCamera = allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...state, screenSharing: false, screenSharingSeparate: false },
    });
    await vi.advanceTimersByTimeAsync(0);
    const camera = scope.getState(callPictureInPictureMediaModel.$nativePeerTile);
    expect(camera.videoTrack).toBe(currentTrack);
    video.srcObject = camera.stream;
    video.dispatchEvent(new Event("playing"));
    expect(native.current).toBe(original);
    await vi.advanceTimersByTimeAsync(NATIVE_SOURCE_SWITCH_TIMEOUT_MS);
    await Promise.all([toScreen, toCamera]);
    vi.useRealTimers();
    expect(native.exit).not.toHaveBeenCalled();
    setTrackMutedBySystem(currentTrack, true);
    await settleMicrotasks();
    expect(native.exit).toHaveBeenCalledTimes(1);
    await end(scope);
  });

  it("closes native PiP if the selected new source never becomes playable", async () => {
    const { scope, owner, native } = await nativeCall();
    await open(scope, owner);
    vi.useFakeTimers();
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: {
        micOn: true,
        cameraOn: true,
        cameraAvailable: true,
        screenSharing: true,
        screenSharingSeparate: true,
      },
    });
    const selecting = allSettled(callModel.$remoteScreenStream, {
      scope,
      params: createFakeStream(["video"]) as unknown as MediaStream,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(native.exit).not.toHaveBeenCalled();
    // The camera is still attached to the element; no frame from the new stream arrived.
    await vi.advanceTimersByTimeAsync(NATIVE_SOURCE_SWITCH_TIMEOUT_MS);
    await selecting;
    vi.useRealTimers();
    expect(native.exit).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await end(scope);
  });

  it("uses the registered peer video, closes on interruption and removes automatic registration on replacement", async () => {
    const { scope, owner, video, registration, native, currentTrack } = await nativeCall();
    const { request, exit } = native;
    expect(video).toHaveProperty("autoPictureInPicture", true);
    await open(scope, owner);
    expect(request).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$openWindow)?.handle).toMatchObject({
      mode: "native",
      video,
    });
    setTrackMutedBySystem(currentTrack, true);
    await settleMicrotasks();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    expect(video).toHaveProperty("autoPictureInPicture", false);
    setTrackMutedBySystem(currentTrack, false);
    video.srcObject = scope.getState(callPictureInPictureMediaModel.$peerTile).stream;
    browser.visibility(false);
    await request();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await exit();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    await request();
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(exit).toHaveBeenCalledTimes(3);
    await open(scope, owner);
    expect(request).toHaveBeenCalledTimes(4);
    await allSettled(pipModel.peerVideoUnmounted, { scope, params: registration });
    await settleMicrotasks();
    expect(exit).toHaveBeenCalledTimes(4);
    await end(scope);
  });

  it("keeps the active second native window when the first request resolves late", async () => {
    const { scope, owner, native } = await nativeCall();
    const pending = deferredWindow<PictureInPictureWindow>();
    native.request.mockReturnValueOnce(pending.promise);
    const opening = open(scope, owner);
    const first = native.enter();
    native.leave();
    const second = native.enter();
    pending.finish(first);
    await opening;
    expect(scope.getState(pipLifecycleModel.$openWindow)?.handle).toMatchObject({
      mode: "native",
      pictureInPictureWindow: second,
    });
    expect(native.exit).not.toHaveBeenCalled();
    await end(scope);
    expect(native.exit).toHaveBeenCalledTimes(1);
    expect(native.current).toBeNull();
  });

  it("closes an entered native window immediately on call termination while the request is still pending", async () => {
    const { scope, owner, native } = await nativeCall();
    const pending = deferredWindow<PictureInPictureWindow>();
    native.request.mockReturnValueOnce(pending.promise);
    const opening = open(scope, owner);
    const handle = native.enter();
    const ending = end(scope);
    try {
      await settleMicrotasks();
      expect(native.exit).toHaveBeenCalledTimes(1);
      expect(native.current).toBeNull();
      expect(scope.getState(pipLifecycleModel.$status)).toBe("closing");
    } finally {
      pending.finish(handle);
      await Promise.all([opening, ending]);
    }
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("idle");
  });

  it("closes a native entry arriving after return before the pending request settles", async () => {
    const { scope, owner, native } = await nativeCall();
    const pending = deferredWindow<PictureInPictureWindow>();
    native.request.mockReturnValueOnce(pending.promise);
    const opening = open(scope, owner);
    browser.visibility(false);
    browser.visibility(true);
    const handle = native.enter();
    try {
      await settleMicrotasks();
      expect(native.exit).toHaveBeenCalledTimes(1);
      expect(native.current).toBeNull();
      expect(scope.getState(pipLifecycleModel.$status)).toBe("closing");
    } finally {
      pending.finish(handle);
      await opening;
    }
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await end(scope);
  });

  it("closes a late browser entry for a video whose call has already ended", async () => {
    const { scope, video, native } = await nativeCall();
    await end(scope);
    expect(video).toHaveProperty("autoPictureInPicture", false);
    native.enter();
    await settleMicrotasks();
    expect(native.exit).toHaveBeenCalledTimes(1);
    expect(native.current).toBeNull();
    expect(scope.getState(pipLifecycleModel.$openWindow)).toBeNull();
  });

  it("keeps ownership of a late native window when the browser refuses its exit", async () => {
    const { scope, native, video } = await nativeCall();
    await end(scope);
    native.exit.mockRejectedValueOnce(new DOMException("Exit is blocked"));
    native.enter();
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closeFailed");
    expect(scope.getState(pipLifecycleModel.$openWindow)).toBeNull();
    expect(native.current).not.toBeNull();
    expect(browser.sessionHandlers.has("hangup")).toBe(false);

    native.exit.mockRejectedValueOnce(new DOMException("Exit is still blocked"));
    await allSettled(callModel.$callId, { scope, params: "call-2" });
    await allSettled(callModel.$callRole, { scope, params: "tutor" });
    await allSettled(callModel.$callPhase, { scope, params: "connecting" });
    const owner2 = await mount(scope, openerFrame.window, "call-2");
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closeFailed");
    await open(scope, owner2);
    expect(native.exit).toHaveBeenCalledTimes(3);
    expect(native.current).toBeNull();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(pipLifecycleModel.$errorText)).toBeNull();

    await allSettled(callModel.localMediaAttached, {
      scope,
      params: {
        localStream: createFakeStream() as unknown as MediaStream,
        remoteStream: createFakeStream() as unknown as MediaStream,
      },
    });
    video.srcObject = scope.getState(callPictureInPictureMediaModel.$peerTile).stream;
    await allSettled(pipModel.peerVideoMounted, { scope, params: { callId: "call-2", video } });
    await open(scope, owner2);
    expect(scope.getState(pipLifecycleModel.$openWindow)?.ticket.owner).toBe(owner2);
    await end(scope, "call-2");
  });

  it("retries a retired window after the newer document window closes", async () => {
    const { scope, native } = await nativeCall();
    await end(scope);
    const secondOpener = createPictureInPictureWindow();
    const secondBrowser = installDocumentPictureInPicture(secondOpener.window);
    try {
      await allSettled(callModel.$callId, { scope, params: "call-2" });
      await allSettled(callModel.$callRole, { scope, params: "tutor" });
      await allSettled(callModel.$callPhase, { scope, params: "connecting" });
      const owner2 = await mount(scope, secondOpener.window, "call-2");
      await open(scope, owner2);
      const current = scope.getState(pipLifecycleModel.$openWindow);
      expect(current?.ticket.owner).toBe(owner2);
      native.exit.mockRejectedValueOnce(new DOMException("Exit is blocked"));
      native.enter();
      await settleMicrotasks();
      expect(scope.getState(pipLifecycleModel.$openWindow)).toBe(current);
      expect(secondBrowser.current?.close).not.toHaveBeenCalled();
      if (!current) throw new Error("Expected document PiP");
      await allSettled(pipLifecycleModel.returnRequested, { scope, params: current.ticket });
      expect(native.exit).toHaveBeenCalledTimes(2);
      expect(native.current).toBeNull();
      expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
      await end(scope, "call-2");
    } finally {
      secondBrowser.dispose();
      secondOpener.dispose();
    }
  });

  it("rejects a late unsolicited native entry after returning, and allows explicit manual entry", async () => {
    const { scope, owner, native } = await nativeCall();
    browser.visibility(false);
    browser.visibility(true);
    native.enter();
    await settleMicrotasks();
    expect(native.exit).toHaveBeenCalledTimes(1);
    expect(native.current).toBeNull();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    await open(scope, owner);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await end(scope);
  });

  it("allows a user-activated native entry after returning to the visible opener", async () => {
    const { scope, native } = await nativeCall();
    browser.visibility(false);
    browser.visibility(true);
    Object.defineProperty(openerFrame.window.navigator, "userActivation", {
      configurable: true,
      value: { isActive: true },
    });
    try {
      await native.request();
      expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
      expect(native.exit).not.toHaveBeenCalled();
      await end(scope);
    } finally {
      Reflect.deleteProperty(openerFrame.window.navigator, "userActivation");
    }
  });

  it("allows direct native entry after return when the video has no native auto support", async () => {
    const { scope, video, native } = await nativeCall();
    Reflect.deleteProperty(video, "autoPictureInPicture");
    video.dispatchEvent(new Event("loadeddata"));
    browser.visibility(false);
    browser.visibility(true);
    await native.request();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    expect(native.exit).not.toHaveBeenCalled();
    await end(scope);
  });

  it("allows the browser's direct native menu to reopen a manually closed window while the opener stays visible", async () => {
    const { scope, native } = await nativeCall();
    await native.request();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await native.exit();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    await native.request();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    expect(native.exit).toHaveBeenCalledTimes(1);
    await end(scope);
  });

  it("allows a new call to retry a refused exit of the previous native window without taking its controls", async () => {
    const { scope, owner, native, video } = await nativeCall();
    await open(scope, owner);
    let rejectExit: (error: unknown) => void = () => undefined;
    native.exit.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          rejectExit = reject;
        })
    );
    const ending = end(scope);
    await settleMicrotasks();
    const newCall = allSettled(callModel.$callId, { scope, params: "call-2" });
    const newRole = allSettled(callModel.$callRole, { scope, params: "tutor" });
    const accepted = allSettled(callModel.$callPhase, { scope, params: "connecting" });
    const owner2 = { callId: "call-2", opener: openerFrame.window };
    const mounting = allSettled(pipModel.hostMounted, { scope, params: owner2 });
    rejectExit(new DOMException("Exit is blocked"));
    await Promise.all([ending, newCall, newRole, accepted, mounting]);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closeFailed");
    expect(scope.getState(pipLifecycleModel.$openWindow)).toBeNull();
    expect(scope.getState(pipLifecycleModel.$errorText)).toContain("Не удалось закрыть");
    expect(browser.sessionHandlers.has("hangup")).toBe(false);
    await open(scope, owner2);
    expect(native.exit).toHaveBeenCalledTimes(2);
    expect(native.current).toBeNull();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(pipLifecycleModel.$errorText)).toBeNull();
    await allSettled(callModel.localMediaAttached, {
      scope,
      params: {
        localStream: createFakeStream() as unknown as MediaStream,
        remoteStream: createFakeStream() as unknown as MediaStream,
      },
    });
    video.srcObject = scope.getState(callPictureInPictureMediaModel.$peerTile).stream;
    await allSettled(pipModel.peerVideoMounted, { scope, params: { callId: "call-2", video } });
    await open(scope, owner2);
    expect(scope.getState(pipLifecycleModel.$openWindow)?.ticket.owner).toBe(owner2);
    expect(browser.sessionHandlers.has("hangup")).toBe(true);
    await end(scope, "call-2");
  });

  it("withdraws the system entry and refuses a frozen video until it is playing again", async () => {
    const { scope, owner, native } = await nativeCall();
    expect(browser.sessionHandlers.has("enterpictureinpicture")).toBe(true);
    native.setPaused(true);
    expect(browser.sessionHandlers.has("enterpictureinpicture")).toBe(false);
    await open(scope, owner);
    expect(native.request).not.toHaveBeenCalled();
    expect(scope.getState(pipLifecycleModel.$errorText)).toContain(
      "Видео собеседника пока недоступно"
    );
    native.setPaused(false);
    expect(browser.sessionHandlers.has("enterpictureinpicture")).toBe(true);
    await open(scope, owner);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await end(scope);
  });

  it("keeps the current native call controls and allows retry after a refused exit", async () => {
    const { scope, owner, native } = await nativeCall();
    await open(scope, owner);
    const ticket = scope.getState(pipLifecycleModel.$openWindow)?.ticket;
    if (!ticket) throw new Error("Expected an open native window");
    native.exit.mockRejectedValueOnce(new DOMException("Exit is blocked"));
    await allSettled(pipLifecycleModel.returnRequested, { scope, params: ticket });
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    expect(scope.getState(pipLifecycleModel.$errorText)).toContain("Не удалось закрыть");
    expect(browser.sessionHandlers.has("hangup")).toBe(true);
    await allSettled(pipLifecycleModel.returnRequested, { scope, params: ticket });
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(pipLifecycleModel.$errorText)).toBeNull();
    expect(native.current).toBeNull();
    await end(scope);
  });

  it.each([false, true])(
    "allows retry after an exit refusal with an interrupted native source (restore first: %s)",
    async (restoreFirst) => {
      const { scope, owner, native, currentTrack } = await nativeCall();
      await open(scope, owner);
      const ticket = scope.getState(pipLifecycleModel.$openWindow)?.ticket;
      if (!ticket) throw new Error("Expected an open native window");
      native.exit.mockRejectedValueOnce(new DOMException("Exit is blocked"));
      setTrackMutedBySystem(currentTrack, true);
      await settleMicrotasks();
      expect(scope.getState(pipLifecycleModel.$status)).toBe("closeFailed");
      expect(scope.getState(pipLifecycleModel.$openWindow)?.ticket).toBe(ticket);
      expect(scope.getState(pipLifecycleModel.$errorText)).toContain("Не удалось закрыть");
      expect(browser.sessionHandlers.has("hangup")).toBe(true);
      if (restoreFirst) {
        setTrackMutedBySystem(currentTrack, false);
        await settleMicrotasks();
      }
      expect(scope.getState(pipLifecycleModel.$status)).toBe(restoreFirst ? "open" : "closeFailed");
      expect(browser.sessionHandlers.has("hangup")).toBe(true);
      await allSettled(pipLifecycleModel.returnRequested, { scope, params: ticket });
      expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
      expect(scope.getState(pipLifecycleModel.$errorText)).toBeNull();
      expect(native.exit).toHaveBeenCalledTimes(2);
      expect(native.current).toBeNull();
      await end(scope);
    }
  );

  it("keeps the system hangup action available if the current native window refuses to close on a muted track", async () => {
    const { scope, owner, native, currentTrack } = await nativeCall();
    await open(scope, owner);
    native.exit.mockRejectedValueOnce(new DOMException("Exit is blocked"));
    setTrackMutedBySystem(currentTrack, true);
    await settleMicrotasks();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closeFailed");
    browser.sessionHandlers.get("hangup")?.({});
    await settleMicrotasks();
    expect(scope.getState(callModel.$callPhase)).toBe("idle");
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    expect(native.current).toBeNull();
  });

  it("closes a cancelled WebKit entry even when its mode-change event arrives after the request times out", async () => {
    const { scope, owner, video } = await nativeCall();
    const modeChanged = (mode: WebKitPresentationMode) => {
      Object.defineProperty(video, "webkitPresentationMode", { value: mode });
      video.dispatchEvent(new Event("webkitpresentationmodechanged"));
    };
    const setMode = vi.fn((mode: WebKitPresentationMode) => {
      if (mode === "inline") modeChanged(mode);
    });
    Object.defineProperties(video, {
      requestPictureInPicture: { value: undefined },
      webkitPresentationMode: { value: "inline", configurable: true },
      webkitSupportsPresentationMode: { value: () => true, configurable: true },
      webkitSetPresentationMode: { value: setMode, configurable: true },
    });
    vi.useFakeTimers();
    const opening = open(scope, owner);
    browser.visibility(false);
    browser.visibility(true);
    await vi.advanceTimersByTimeAsync(3000);
    await opening;
    vi.useRealTimers();
    expect(scope.getState(pipLifecycleModel.$status)).toBe("closed");
    modeChanged("picture-in-picture");
    await settleMicrotasks();
    expect(setMode).toHaveBeenLastCalledWith("inline");
    expect(video).toHaveProperty("webkitPresentationMode", "inline");
    expect(scope.getState(pipLifecycleModel.$openWindow)).toBeNull();
    setMode.mockImplementation(modeChanged);
    await open(scope, owner);
    expect(scope.getState(pipLifecycleModel.$status)).toBe("open");
    await end(scope);
  });
});
