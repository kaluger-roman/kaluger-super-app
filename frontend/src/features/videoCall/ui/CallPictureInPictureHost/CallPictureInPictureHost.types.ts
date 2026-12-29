import type { EmotionCache } from "@emotion/cache";

export type PictureInPicturePortal = {
  window: Window;
  root: HTMLElement;
  cache: EmotionCache;
};
