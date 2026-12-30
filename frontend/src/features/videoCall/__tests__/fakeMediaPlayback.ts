import { vi } from "vitest";

// happy-dom never plays media: `play()` marks the media elements as playing, `setPaused(true)`
// stands for the system pausing them. Spies only, so `vi.restoreAllMocks()` in `afterEach` undoes
// it all.
export const stubMediaPlayback = () => {
  let paused = true;
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {
    paused = false;
  });

  return {
    play,
    setPaused: (value: boolean) => {
      paused = value;
    },
    blockNextPlay: (name = "NotAllowedError") =>
      play.mockImplementationOnce(async () => {
        throw new DOMException("refused", name);
      }),
  };
};

export type MediaPlaybackStub = ReturnType<typeof stubMediaPlayback>;

// Multiple streams may be refused independently by the browser. The shared
// continuation tests must not use a single paused flag for every media element.
export const stubIndependentMediaPlayback = (
  initiallyAllowed: (element: HTMLMediaElement) => boolean = () => false
) => {
  const playing = new WeakSet<HTMLMediaElement>();
  let allowed = false;
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (
    this: HTMLMediaElement
  ) {
    return !playing.has(this);
  });
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (
    this: HTMLMediaElement
  ) {
    if (!allowed && !initiallyAllowed(this)) throw new DOMException("refused", "NotAllowedError");
    playing.add(this);
    this.dispatchEvent(new Event("playing"));
  });
  return {
    play,
    allow: () => {
      allowed = true;
    },
  };
};
