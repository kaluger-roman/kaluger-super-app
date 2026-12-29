import { afterEach, describe, expect, it, vi } from "vitest";

import type { CallPictureInPictureMediaSessionAction } from "../callPictureInPicture.types";
import {
  registerPictureInPictureMediaSession,
  syncPictureInPictureMediaSession,
} from "../callPictureInPictureMediaSession.helpers";

const descriptor = Object.getOwnPropertyDescriptor(navigator, "mediaSession");

const fakeSession = () => {
  const handlers = new Map<CallPictureInPictureMediaSessionAction, (details: unknown) => void>();
  const setActionHandler = vi.fn(
    (
      action: CallPictureInPictureMediaSessionAction,
      handler: ((details: unknown) => void) | null
    ) => {
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
    }
  );
  const setMicrophoneActive = vi.fn();
  const setCameraActive = vi.fn();
  Object.defineProperty(navigator, "mediaSession", {
    value: { setActionHandler, setMicrophoneActive, setCameraActive },
    configurable: true,
  });
  return { handlers, setActionHandler, setMicrophoneActive, setCameraActive };
};

afterEach(() => {
  if (descriptor) Object.defineProperty(navigator, "mediaSession", descriptor);
  else Reflect.deleteProperty(navigator, "mediaSession");
});

describe("picture-in-picture media session actions", () => {
  it("should safely do nothing without Media Session support", () => {
    const enter = vi.fn();
    const cleanup = registerPictureInPictureMediaSession(navigator, {
      enterPictureInPicture: enter,
    });
    expect(cleanup).not.toThrow();
    expect(() =>
      syncPictureInPictureMediaSession(navigator, { microphoneActive: true, cameraActive: true })
    ).not.toThrow();
    expect(enter).not.toHaveBeenCalled();
  });

  it("should register entry and call controls, including the browser's entry reason, and unregister each one", () => {
    const { handlers, setActionHandler } = fakeSession();
    const callbacks = {
      enterPictureInPicture: vi.fn(),
      toggleMicrophone: vi.fn(),
      toggleCamera: vi.fn(),
      hangUp: vi.fn(),
    };
    const cleanup = registerPictureInPictureMediaSession(navigator, callbacks);

    handlers.get("enterpictureinpicture")?.({ enterPictureInPictureReason: "contentoccluded" });
    handlers.get("enterpictureinpicture")?.({ enterPictureInPictureReason: "useraction" });
    handlers.get("enterpictureinpicture")?.({ enterPictureInPictureReason: "unknown" });
    expect(callbacks.enterPictureInPicture.mock.calls).toEqual([
      ["contentoccluded"],
      ["useraction"],
      [undefined],
    ]);
    handlers.get("togglemicrophone")?.({});
    handlers.get("togglecamera")?.({});
    handlers.get("hangup")?.({});
    expect(callbacks.toggleMicrophone).toHaveBeenCalledTimes(1);
    expect(callbacks.toggleCamera).toHaveBeenCalledTimes(1);
    expect(callbacks.hangUp).toHaveBeenCalledTimes(1);
    cleanup();
    expect(handlers.size).toBe(0);
    expect(setActionHandler).toHaveBeenCalledWith("enterpictureinpicture", null);
    expect(setActionHandler).toHaveBeenCalledWith("togglemicrophone", null);
    expect(setActionHandler).toHaveBeenCalledWith("togglecamera", null);
    expect(setActionHandler).toHaveBeenCalledWith("hangup", null);
  });

  it("should keep supported actions available when the browser rejects one", () => {
    const { handlers, setActionHandler } = fakeSession();
    setActionHandler.mockImplementationOnce(() => {
      throw new TypeError("unknown action");
    });
    const enter = vi.fn();
    const camera = vi.fn();
    const cleanup = registerPictureInPictureMediaSession(navigator, {
      enterPictureInPicture: enter,
      toggleCamera: camera,
    });

    expect(handlers.has("enterpictureinpicture")).toBe(false);
    handlers.get("togglecamera")?.({});
    expect(camera).toHaveBeenCalledTimes(1);
    cleanup();
    expect(setActionHandler).not.toHaveBeenCalledWith("enterpictureinpicture", null);
    expect(setActionHandler).toHaveBeenCalledWith("togglecamera", null);
  });

  it("should ignore a stale callback and preserve the action of a newer owner when an older owner cleans up", () => {
    const { handlers, setActionHandler } = fakeSession();
    const older = vi.fn();
    const newer = vi.fn();
    const olderHangUp = vi.fn();
    const cleanupOlder = registerPictureInPictureMediaSession(navigator, {
      enterPictureInPicture: older,
      hangUp: olderHangUp,
    });
    const stale = handlers.get("enterpictureinpicture");
    const cleanupNewer = registerPictureInPictureMediaSession(navigator, {
      enterPictureInPicture: newer,
    });

    stale?.({ enterPictureInPictureReason: "contentoccluded" });
    handlers.get("hangup")?.({});
    expect(olderHangUp).not.toHaveBeenCalled();
    cleanupOlder();
    expect(setActionHandler).not.toHaveBeenCalledWith("enterpictureinpicture", null);
    expect(older).not.toHaveBeenCalled();
    handlers.get("enterpictureinpicture")?.({ enterPictureInPictureReason: "contentoccluded" });
    expect(newer).toHaveBeenCalledWith("contentoccluded");
    cleanupNewer();
    expect(setActionHandler).toHaveBeenCalledWith("enterpictureinpicture", null);
  });

  it("should invalidate its callback even when unregistering fails", () => {
    const { handlers, setActionHandler } = fakeSession();
    const hangUp = vi.fn();
    const cleanup = registerPictureInPictureMediaSession(navigator, { hangUp });
    setActionHandler.mockImplementationOnce(() => {
      throw new DOMException("Unavailable");
    });

    cleanup();
    handlers.get("hangup")?.({});
    expect(hangUp).not.toHaveBeenCalled();
  });
});

describe("picture-in-picture Media Session indicators", () => {
  it("should synchronize the independent camera and microphone states", () => {
    const { setCameraActive, setMicrophoneActive } = fakeSession();
    syncPictureInPictureMediaSession(navigator, { microphoneActive: true, cameraActive: false });
    expect(setMicrophoneActive).toHaveBeenCalledWith(true);
    expect(setCameraActive).toHaveBeenCalledWith(false);

    setMicrophoneActive.mockImplementationOnce(() => {
      throw new Error("Unavailable");
    });
    syncPictureInPictureMediaSession(navigator, { microphoneActive: false, cameraActive: true });
    expect(setCameraActive).toHaveBeenLastCalledWith(true);
  });

  it("should clear the indicators on owner termination without changing a newer owner's indicators", () => {
    const { setCameraActive, setMicrophoneActive } = fakeSession();
    const cleanupOlder = registerPictureInPictureMediaSession(navigator, {});
    const cleanupNewer = registerPictureInPictureMediaSession(navigator, {});
    syncPictureInPictureMediaSession(navigator, { microphoneActive: true, cameraActive: true });

    cleanupOlder(true);
    expect(setMicrophoneActive.mock.calls).toEqual([[true]]);
    expect(setCameraActive.mock.calls).toEqual([[true]]);
    cleanupNewer(true);
    expect(setMicrophoneActive.mock.calls).toEqual([[true], [false]]);
    expect(setCameraActive.mock.calls).toEqual([[true], [false]]);
  });
});
