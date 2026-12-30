import { useRef } from "react";

import { useUnit } from "effector-react";

import {
  isDoubleTap,
  isInteractiveTarget,
  isTap,
  isVideoDoubleClick,
  toTapSample,
} from "./CallStage.helpers";
import type {
  DoubleTapHandlers,
  MouseDownSample,
  PointerStart,
  TapSample,
} from "./CallStage.types";
import { callFullscreenModel } from "../../model";

// iOS Safari does not report a double tap as dblclick, so taps are told apart here; the dblclick
// Android synthesizes after two taps is ignored, or the mode would switch twice.
export const useDoubleTapToggle = (): DoubleTapHandlers => {
  const { toggle, doubleTapToggle } = useUnit({
    toggle: callFullscreenModel.fullscreenToggled,
    doubleTapToggle: callFullscreenModel.doubleTapToggled,
  });
  const pointers = useRef(new Map<number, PointerStart>());
  const lastTap = useRef<TapSample | null>(null);
  const isMultiTouch = useRef(false);
  const lastPointerType = useRef("mouse");
  const mousePresses = useRef<MouseDownSample[]>([]);

  const release = (pointerId: number) => {
    pointers.current.delete(pointerId);
    if (pointers.current.size === 0) isMultiTouch.current = false;
  };

  return {
    onPointerDown: (event) => {
      lastPointerType.current = event.pointerType;
      if (event.pointerType === "mouse") {
        const press = { time: event.timeStamp, interactive: isInteractiveTarget(event.target) };
        mousePresses.current = [...mousePresses.current.slice(-1), press];
        return;
      }
      if (isInteractiveTarget(event.target)) return;
      pointers.current.set(event.pointerId, toTapSample(event));
      if (pointers.current.size > 1) {
        isMultiTouch.current = true;
        lastTap.current = null;
      }
    },
    onPointerUp: (event) => {
      const start = pointers.current.get(event.pointerId);
      const partOfPinch = isMultiTouch.current;
      release(event.pointerId);
      if (!start || partOfPinch) return;
      const end = toTapSample(event);
      if (!isTap(start, end)) {
        lastTap.current = null;
      } else if (isDoubleTap(lastTap.current, end)) {
        lastTap.current = null;
        doubleTapToggle();
      } else {
        lastTap.current = end;
      }
    },
    onPointerCancel: (event) => {
      release(event.pointerId);
      lastTap.current = null;
    },
    onDoubleClick: () => {
      if (lastPointerType.current === "mouse" && isVideoDoubleClick(mousePresses.current)) toggle();
    },
  };
};
