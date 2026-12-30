import type { RefObject } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useUnit } from "effector-react";

import { ZOOM_SCALE_VAR, ZOOM_X_VAR, ZOOM_Y_VAR } from "./VideoTile.constants";
import {
  getPointerDistance,
  getPointerMidpoint,
  getStageGeometry,
  getVideoLayoutRect,
  getWheelZoomFactor,
  readGesture,
  resumePlayback,
  toCenterOffset,
} from "./VideoTile.helpers";
import type { GesturePoint, MediaPlayback } from "./VideoTile.types";
import { callModel, callPictureInPictureModel, callZoomModel } from "../../model";

// Keeps a call video attached to its stream and playing: iOS Safari pauses it in the background.
export const useCallVideoPlayback = (
  videoRef: RefObject<HTMLVideoElement | null>,
  stream: MediaStream | null
): MediaPlayback => {
  const [isBlocked, setBlocked] = useState(false);
  const attached = useRef<HTMLVideoElement | null>(null);
  const attempt = useRef(0);

  const resume = useCallback(() => {
    const element = videoRef.current;
    if (!element || attached.current !== element || !element.srcObject) return;
    const currentAttempt = ++attempt.current;
    if (!element.paused) {
      setBlocked(false);
      return;
    }
    resumePlayback(element, (blocked) => {
      if (attempt.current === currentAttempt && attached.current === element) setBlocked(blocked);
    });
  }, [videoRef]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    const ownerDocument = element.ownerDocument;
    attached.current = element;
    setBlocked(false);
    element.srcObject = stream;
    resume();
    const handleVisibility = () => {
      if (ownerDocument.visibilityState === "visible") resume();
    };
    const handlePlaying = () => {
      if (attached.current === element) {
        attempt.current += 1;
        setBlocked(false);
      }
    };
    ownerDocument.addEventListener("visibilitychange", handleVisibility);
    element.addEventListener("playing", handlePlaying);
    return () => {
      attempt.current += 1;
      attached.current = null;
      ownerDocument.removeEventListener("visibilitychange", handleVisibility);
      element.removeEventListener("playing", handlePlaying);
      // A stream switch on the same element keeps the native PiP window alive.
      if (!element.isConnected) element.srcObject = null;
    };
  }, [videoRef, stream, resume]);

  return { isBlocked, resume };
};

export const useZoomTransform = (
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean
): void => {
  const zoom = useUnit(callZoomModel.$zoom);

  useLayoutEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    if (!enabled) {
      element.style.removeProperty(ZOOM_SCALE_VAR);
      element.style.removeProperty(ZOOM_X_VAR);
      element.style.removeProperty(ZOOM_Y_VAR);
      return;
    }
    element.style.setProperty(ZOOM_SCALE_VAR, String(zoom.scale));
    element.style.setProperty(ZOOM_X_VAR, `${zoom.offsetX}px`);
    element.style.setProperty(ZOOM_Y_VAR, `${zoom.offsetY}px`);
  }, [videoRef, enabled, zoom]);
};

// Wheel and pinch zoom around the pointer, one pointer pans. The wheel listener is native and
// non-passive: React's is passive, and a ctrl + wheel (trackpad pinch) would zoom the whole page.
// Desktop Safari reports a trackpad pinch only as gesture events; iOS sends them next to the
// touch pointers, which already zoom.
export const useZoomGestures = (
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean
): void => {
  const { zoomedAt, panned } = useUnit({
    zoomedAt: callZoomModel.zoomedAt,
    panned: callZoomModel.panned,
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !enabled) return;
    const pointers = new Map<number, GesturePoint>();
    let gestureScale = 1;

    const zoomAround = (factor: number, point: GesturePoint) => {
      const box = getVideoLayoutRect(video);
      if (!box) return;
      const focus = toCenterOffset(point, box);
      zoomedAt({ factor, focusX: focus.x, focusY: focus.y });
    };

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAround(getWheelZoomFactor(event, video.clientHeight), {
        x: event.clientX,
        y: event.clientY,
      });
    };

    const handleGestureStart = (event: Event) => {
      event.preventDefault();
      gestureScale = 1;
    };

    const handleGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = readGesture(event);
      if (!gesture || gesture.scale <= 0 || pointers.size > 0) return;
      zoomAround(gesture.scale / gestureScale, gesture.point);
      gestureScale = gesture.scale;
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      video.setPointerCapture(event.pointerId);
    };

    const handlePointerMove = (event: PointerEvent) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const current = { x: event.clientX, y: event.clientY };
      const other = Array.from(pointers).find(([id]) => id !== event.pointerId)?.[1];
      pointers.set(event.pointerId, current);
      if (!other) {
        panned({ dx: current.x - previous.x, dy: current.y - previous.y });
        return;
      }
      const before = getPointerMidpoint(previous, other);
      const after = getPointerMidpoint(current, other);
      const distance = getPointerDistance(previous, other);
      if (distance > 0) zoomAround(getPointerDistance(current, other) / distance, before);
      panned({ dx: after.x - before.x, dy: after.y - before.y });
    };

    const handlePointerEnd = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
    };

    video.addEventListener("wheel", handleWheel, { passive: false });
    video.addEventListener("gesturestart", handleGestureStart);
    video.addEventListener("gesturechange", handleGestureChange);
    video.addEventListener("pointerdown", handlePointerDown);
    video.addEventListener("pointermove", handlePointerMove);
    video.addEventListener("pointerup", handlePointerEnd);
    video.addEventListener("pointercancel", handlePointerEnd);
    return () => {
      video.removeEventListener("wheel", handleWheel);
      video.removeEventListener("gesturestart", handleGestureStart);
      video.removeEventListener("gesturechange", handleGestureChange);
      video.removeEventListener("pointerdown", handlePointerDown);
      video.removeEventListener("pointermove", handlePointerMove);
      video.removeEventListener("pointerup", handlePointerEnd);
      video.removeEventListener("pointercancel", handlePointerEnd);
    };
  }, [videoRef, enabled, zoomedAt, panned]);
};

// The box changes with the window, the picture size when the peer shares another window.
export const useStageGeometry = (
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled: boolean
): void => {
  const { geometryChanged, orientationChanged } = useUnit({
    geometryChanged: callZoomModel.stageGeometryChanged,
    orientationChanged: callZoomModel.windowOrientationChanged,
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !enabled) return;
    const report = () => geometryChanged(getStageGeometry(video));
    const observer = new ResizeObserver(report);
    const view = video.ownerDocument.defaultView;
    const reportOrientation = () => {
      if (view) orientationChanged(view.innerHeight >= view.innerWidth ? "portrait" : "landscape");
    };

    observer.observe(video);
    video.addEventListener("loadedmetadata", report);
    video.addEventListener("resize", report);
    view?.addEventListener("resize", reportOrientation);
    report();
    reportOrientation();
    return () => {
      observer.disconnect();
      video.removeEventListener("loadedmetadata", report);
      video.removeEventListener("resize", report);
      view?.removeEventListener("resize", reportOrientation);
      geometryChanged(null);
    };
  }, [videoRef, enabled, geometryChanged, orientationChanged]);
};

export const usePeerVideoRegistration = (
  videoRef: RefObject<HTMLVideoElement | null>,
  isPeer: boolean
): void => {
  const callId = useUnit(callModel.$callId);
  const { mounted, unmounted } = useUnit({
    mounted: callPictureInPictureModel.peerVideoMounted,
    unmounted: callPictureInPictureModel.peerVideoUnmounted,
  });
  useEffect(() => {
    const video = videoRef.current;
    if (!isPeer || !video || !callId) return;
    const registration = { callId, video };
    mounted(registration);
    return () => {
      unmounted(registration);
    };
  }, [videoRef, isPeer, callId, mounted, unmounted]);
};
