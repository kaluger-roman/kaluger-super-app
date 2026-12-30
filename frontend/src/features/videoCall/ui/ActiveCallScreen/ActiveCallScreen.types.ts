import type { PointerEvent } from "react";

export type ActivityHandlers = {
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: () => void;
  onWheel: () => void;
};
