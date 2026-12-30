import { ThemeProvider } from "@mui/material";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { allSettled, createWatch, fork, scopeBind } from "effector";
import type { EventCallable, Scope } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { theme } from "@shared";

import { stubMediaPlayback } from "../../../__tests__/fakeMediaPlayback";
import type { MediaPlaybackStub } from "../../../__tests__/fakeMediaPlayback";
import {
  callFullscreenModel,
  callModel,
  callPresenceModel,
  callZoomModel,
  peerAudioModel,
} from "../../../model";
import { createPictureInPictureWindow } from "../../../model/__tests__/fakePictureInPicture";
import { createFakeTrack } from "../../../model/__tests__/fakeWebrtc";
import { ZOOM_RESET } from "../../../model/callFullscreen.constants";
import { CallPlaybackGroup } from "../../CallPlaybackGroup";
import { CallVideo } from "../CallVideo";
import { resumePlayback } from "../VideoTile.helpers";

const fakeStream = () => new MediaStream();
const RESUME_LABEL = /Нажмите, чтобы продолжить звонок/;
const LOST_PEER = {
  presence: "disconnected",
  audioSuspended: false,
  videoSuspended: false,
} as const;

let media: MediaPlaybackStub;

const waitForPlayback = () => Promise.allSettled(media.play.mock.results.map(({ value }) => value));

beforeEach(() => {
  media = stubMediaPlayback();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const interruptedPeer = (soundBlocked = false) =>
  fork({
    values: [
      [callPresenceModel.$peerPresence, LOST_PEER],
      [peerAudioModel.$peerAudioBlocked, soundBlocked],
    ],
  });

const groupedVideo = (
  stream: MediaStream | null,
  {
    isPeer = false,
    hidden = false,
    scope = fork(),
    fit = "cover",
  }: { isPeer?: boolean; hidden?: boolean; scope?: Scope; fit?: "cover" | "contain" } = {}
) => (
  <EffectorProvider value={scope}>
    <ThemeProvider theme={theme}>
      <CallPlaybackGroup onContinueAudio={scopeBind(peerAudioModel.continueCallClicked, { scope })}>
        <div data-testid="call-video-tile">
          <CallVideo
            stream={stream}
            hidden={hidden}
            fit={fit}
            layout="overlay"
            isPeer={isPeer}
            isSelf={!isPeer}
            ariaLabel="Видео звонка"
          />
        </div>
      </CallPlaybackGroup>
    </ThemeProvider>
  </EffectorProvider>
);

const renderVideo = (stream: MediaStream | null, options?: Parameters<typeof groupedVideo>[1]) =>
  render(groupedVideo(stream, options));

describe("resumePlayback", () => {
  it("should play a paused video that has a stream", () => {
    const element = document.createElement("video");
    element.srcObject = fakeStream();

    resumePlayback(element, vi.fn());

    expect(media.play).toHaveBeenCalledTimes(1);
  });

  it("should leave a playing video or one without a stream alone", () => {
    const element = document.createElement("video");
    resumePlayback(element, vi.fn());
    element.srcObject = fakeStream();
    media.setPaused(false);
    resumePlayback(element, vi.fn());

    expect(media.play).not.toHaveBeenCalled();
  });

  it("should report a play that needs a gesture, but not one a newer stream aborted", async () => {
    const element = document.createElement("video");
    element.srcObject = fakeStream();
    const onBlocked = vi.fn();

    media.blockNextPlay();
    resumePlayback(element, onBlocked);
    await waitForPlayback();
    expect(onBlocked).toHaveBeenLastCalledWith(true);

    onBlocked.mockClear();
    media.blockNextPlay("AbortError");
    resumePlayback(element, onBlocked);
    await waitForPlayback();
    expect(onBlocked).not.toHaveBeenCalled();
  });
});

describe("CallVideo playback (regression: iOS Safari pause button over a frozen call video)", () => {
  it("should start playing as soon as the stream is attached", async () => {
    renderVideo(fakeStream());

    expect(media.play).toHaveBeenCalledTimes(1);
    await act(waitForPlayback);
    expect(screen.queryByRole("button", { name: RESUME_LABEL })).not.toBeInTheDocument();
  });

  it("should resume when the browser pauses the video", async () => {
    const { container } = renderVideo(fakeStream());
    await act(waitForPlayback);
    const video = container.querySelector("video") as HTMLVideoElement;
    media.play.mockClear();
    media.setPaused(true);

    fireEvent.pause(video);

    expect(media.play).toHaveBeenCalledTimes(1);
    await act(waitForPlayback);
  });

  it("should resume when the user comes back to the tab", async () => {
    renderVideo(fakeStream());
    await act(waitForPlayback);
    media.play.mockClear();
    media.setPaused(true);

    fireEvent(document, new Event("visibilitychange"));

    expect(media.play).toHaveBeenCalledTimes(1);
    await act(waitForPlayback);
  });

  it("should ask for a tap when the browser refuses to resume, and resume on it", async () => {
    const consoleError = vi.spyOn(console, "error");
    media.blockNextPlay();
    renderVideo(fakeStream());
    await act(waitForPlayback);

    const overlay = screen.getByRole("button", { name: RESUME_LABEL });
    fireEvent.click(overlay);
    await act(waitForPlayback);

    expect(media.play).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: RESUME_LABEL })).not.toBeInTheDocument();
    expect(consoleError.mock.calls.map(([message]) => message)).not.toContainEqual(
      expect.stringContaining("inside a test was not wrapped in act")
    );
  });

  it("should keep a press on the resume button from reaching the call screen", async () => {
    const onPointerDown = vi.fn();
    const onDoubleClick = vi.fn();
    media.blockNextPlay();
    render(
      <ThemeProvider theme={theme}>
        <CallPlaybackGroup onContinueAudio={vi.fn()}>
          <div onPointerDown={onPointerDown} onDoubleClick={onDoubleClick}>
            <CallVideo
              stream={fakeStream()}
              hidden={false}
              fit="cover"
              layout="overlay"
              isPeer={false}
              isSelf
              ariaLabel="Видео звонка"
            />
          </div>
        </CallPlaybackGroup>
      </ThemeProvider>
    );
    await act(waitForPlayback);
    const overlay = screen.getByRole("button", { name: RESUME_LABEL });

    fireEvent.pointerDown(overlay, { pointerType: "touch" });
    fireEvent.doubleClick(overlay);
    expect(onPointerDown).not.toHaveBeenCalled();
    expect(onDoubleClick).not.toHaveBeenCalled();

    fireEvent.click(overlay);
    await act(waitForPlayback);
    expect(media.play).toHaveBeenCalledTimes(2);
  });

  it("should not ask for a tap over the placeholder of an interrupted peer", async () => {
    media.blockNextPlay();
    renderVideo(fakeStream(), { isPeer: true, hidden: true, scope: interruptedPeer() });
    await act(waitForPlayback);

    expect(screen.queryByRole("button", { name: RESUME_LABEL })).not.toBeInTheDocument();
  });

  it("should ask for a tap over the peer's own placeholder when only its camera is off", async () => {
    media.blockNextPlay();
    renderVideo(fakeStream(), { isPeer: true, hidden: true });
    await act(waitForPlayback);

    expect(screen.getByRole("button", { name: RESUME_LABEL })).toBeInTheDocument();
  });

  it("should never play sound from the video: the peer is heard through its own audio", async () => {
    const { container } = renderVideo(fakeStream(), { isPeer: true });
    await act(waitForPlayback);

    expect((container.querySelector("video") as HTMLVideoElement).muted).toBe(true);
  });

  it("should not offer picture-in-picture", async () => {
    const { container } = renderVideo(fakeStream());
    await act(waitForPlayback);

    expect(container.querySelector("video")).toHaveAttribute("disablepictureinpicture");
  });
});

describe("CallVideo source and orientation", () => {
  it("ignores a late refusal from a replaced stream and detaches the current stream on unmount", async () => {
    let rejectOld: (error: unknown) => void = () => undefined;
    const oldPlay = new Promise<void>((_, reject) => {
      rejectOld = reject;
    });
    media.play.mockReturnValueOnce(oldPlay);
    const oldStream = fakeStream();
    const nextStream = fakeStream();
    const scope = fork();
    const { container, rerender, unmount } = renderVideo(oldStream, { scope });
    const video = container.querySelector("video") as HTMLVideoElement;
    rerender(groupedVideo(nextStream, { scope }));
    await act(async () => {
      rejectOld({ name: "NotAllowedError" });
      await waitForPlayback();
    });
    expect(video.srcObject).toBe(nextStream);
    expect(screen.queryByRole("button", { name: RESUME_LABEL })).not.toBeInTheDocument();
    unmount();
    expect(video.srcObject).toBeNull();
  });

  it("recognizes a blocked play from another browser realm", async () => {
    const opener = createPictureInPictureWindow();
    onTestFinished(opener.dispose);
    const element = document.createElement("video");
    element.srcObject = fakeStream();
    const onBlocked = vi.fn();
    const error = new (opener.window as Window & typeof globalThis).DOMException(
      "Refused",
      "NotAllowedError"
    );
    media.play.mockRejectedValueOnce(error);
    resumePlayback(element, onBlocked);
    await waitForPlayback();
    expect(onBlocked).toHaveBeenCalledWith(true);
  });

  it("mirrors only the local camera and follows a replacement rear camera on the same tile", async () => {
    const scope = fork();
    const streamFor = (facingMode: string) => {
      const stream = fakeStream();
      const track = createFakeTrack("video");
      vi.spyOn(track, "getSettings").mockReturnValue({ facingMode });
      vi.spyOn(stream, "getVideoTracks").mockReturnValue([track as unknown as MediaStreamTrack]);
      return stream;
    };
    const front = streamFor("user");
    const rear = streamFor("environment");
    const { container, rerender } = renderVideo(front, { scope });
    await act(waitForPlayback);
    const video = container.querySelector("video");
    expect(video).toHaveAttribute("data-mirrored", "true");
    const show = (stream: MediaStream, isPeer: boolean, fit: "cover" | "contain" = "cover") =>
      rerender(groupedVideo(stream, { scope, isPeer, fit }));
    show(rear, false);
    await act(waitForPlayback);
    expect(video).toHaveAttribute("data-mirrored", "false");
    show(front, true);
    await act(waitForPlayback);
    expect(video).toHaveAttribute("data-mirrored", "false");
    show(front, false, "contain");
    await act(waitForPlayback);
    expect(video).toHaveAttribute("data-mirrored", "false");
  });

  it("listens for visibility in the document that owns the video", async () => {
    const opener = createPictureInPictureWindow();
    onTestFinished(opener.dispose);
    const secondDocument = opener.window.document;
    const container = secondDocument.createElement("div");
    secondDocument.body.appendChild(container);
    const { unmount } = render(
      <ThemeProvider theme={theme}>
        <CallVideo
          stream={fakeStream()}
          hidden={false}
          fit="cover"
          layout="overlay"
          isPeer={false}
          isSelf
          ariaLabel="Видео звонка"
        />
      </ThemeProvider>,
      { container }
    );
    const video = container.querySelector("video") as HTMLVideoElement;
    expect(video.ownerDocument).toBe(secondDocument);
    const resume = vi.spyOn(video, "play").mockResolvedValue(undefined);
    resume.mockClear();
    vi.spyOn(video, "paused", "get").mockReturnValue(true);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(resume).not.toHaveBeenCalled();
    await act(async () => {
      secondDocument.dispatchEvent(new Event("visibilitychange"));
    });
    expect(resume).toHaveBeenCalledTimes(1);
    unmount();
  });
});

describe("CallVideo with the peer's sound blocked", () => {
  const blockedSound = () => fork({ values: [[peerAudioModel.$peerAudioBlocked, true]] });

  it("should ask for one tap even over an interrupted peer, and resume the sound and the video with it", async () => {
    const scope = interruptedPeer(true);
    const resumed: unknown[] = [];
    const unwatch = createWatch({
      unit: peerAudioModel.resumePeerAudioFx,
      fn: (params) => resumed.push(params),
      scope,
    });
    media.blockNextPlay();
    renderVideo(fakeStream(), { isPeer: true, hidden: true, scope });
    await act(waitForPlayback);

    const [overlay, ...others] = screen.getAllByRole("button", { name: RESUME_LABEL });
    expect(others).toHaveLength(0);
    fireEvent.click(overlay);
    await act(waitForPlayback);
    unwatch();

    expect(media.play).toHaveBeenCalledTimes(2);
    expect(resumed).toHaveLength(1);
    expect(screen.queryByRole("button", { name: RESUME_LABEL })).not.toBeInTheDocument();
  });

  it("should leave the own preview without a second prompt when the peer sound is blocked", async () => {
    renderVideo(fakeStream(), { scope: blockedSound() });
    await act(waitForPlayback);

    expect(screen.getAllByRole("button", { name: RESUME_LABEL })).toHaveLength(1);
    expect(
      within(screen.getByTestId("call-video-tile")).queryByRole("button", { name: RESUME_LABEL })
    ).not.toBeInTheDocument();
  });
});

const SHARED_SCREEN = { micOn: true, cameraOn: true, screenSharing: true, cameraAvailable: true };

describe("CallVideo zoom", () => {
  let resizeCallback: (() => void) | null = null;
  const disconnect = vi.fn();
  const restoreProperties: (() => void)[] = [];

  const stubProperty = (target: object, name: string, value: unknown) => {
    const original = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true, writable: true, value });
    restoreProperties.push(() => {
      if (original) Object.defineProperty(target, name, original);
      else Reflect.deleteProperty(target, name);
    });
  };

  const stubSize = (box: [number, number], picture: [number, number]) => {
    stubProperty(HTMLElement.prototype, "clientWidth", box[0]);
    stubProperty(HTMLElement.prototype, "clientHeight", box[1]);
    stubProperty(HTMLVideoElement.prototype, "videoWidth", picture[0]);
    stubProperty(HTMLVideoElement.prototype, "videoHeight", picture[1]);
  };

  beforeEach(() => {
    resizeCallback = null;
    disconnect.mockReset();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resizeCallback = callback;
        }
        observe = vi.fn();
        disconnect = disconnect;
      }
    );
    stubProperty(Element.prototype, "setPointerCapture", vi.fn());
    stubProperty(Element.prototype, "releasePointerCapture", vi.fn());
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 1440, height: 810 })
    );
    stubSize([1440, 810], [1920, 1080]);
  });

  afterEach(() => {
    restoreProperties
      .splice(0)
      .reverse()
      .forEach((restore) => restore());
  });

  const createScope = (fullscreen = true) =>
    fork({
      values: [
        [callFullscreenModel.$isFullscreen, fullscreen],
        [callModel.$peerMediaState, SHARED_SCREEN],
      ],
    });

  const renderZoomable = async (scope: Scope) => {
    const utils = render(
      <EffectorProvider value={scope}>
        <ThemeProvider theme={theme}>
          <div>
            <CallVideo
              stream={fakeStream()}
              hidden={false}
              fit="contain"
              layout="overlay"
              isPeer={false}
              isSelf
              ariaLabel="Видео звонка"
            />
          </div>
        </ThemeProvider>
      </EffectorProvider>
    );
    const video = utils.container.querySelector("video") as HTMLVideoElement;
    // happy-dom has no offsetParent; the tile is the video's offset parent in the app.
    Object.defineProperty(video, "offsetParent", {
      configurable: true,
      value: video.parentElement,
    });
    await act(waitForPlayback);
    return { ...utils, video };
  };

  // happy-dom's WheelEvent has no ctrlKey / clientX / clientY, so wheels are built by hand.
  const wheelAt = (target: Element, deltaY: number, clientX = 720, clientY = 405) =>
    fireEvent(
      target,
      Object.assign(new Event("wheel", { cancelable: true }), {
        deltaY,
        deltaMode: 0,
        ctrlKey: false,
        clientX,
        clientY,
      })
    );

  const fireGesture = (
    target: Element,
    type: string,
    init: { scale: number; clientX: number; clientY: number }
  ) => fireEvent(target, Object.assign(new Event(type, { cancelable: true }), init));

  const run = (scope: Scope, unit: EventCallable<void>) =>
    act(async () => {
      await allSettled(unit, { scope });
    });

  const zoomOf = (scope: Scope) => scope.getState(callZoomModel.$zoom);

  it("should draw the zoom through CSS variables on the video", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);

    await run(scope, callZoomModel.zoomInClicked);
    await run(scope, callZoomModel.zoomInClicked);
    await act(async () => {
      await allSettled(callZoomModel.panned, { scope, params: { dx: 40, dy: -20 } });
    });

    expect(video.style.getPropertyValue("--call-zoom-scale")).toBe("2");
    expect(video.style.getPropertyValue("--call-zoom-x")).toBe("40px");
    expect(video.style.getPropertyValue("--call-zoom-y")).toBe("-20px");
    expect(video).toHaveAttribute("data-zoomed", "true");
  });

  it("resets the zoom when the window rotates even if the display tile stays landscape", async () => {
    stubProperty(window, "innerWidth", 600);
    stubProperty(window, "innerHeight", 800);
    stubSize([600, 556], [1920, 1080]);
    const scope = createScope();
    const { video } = await renderZoomable(scope);
    await run(scope, callZoomModel.zoomInClicked);
    expect(zoomOf(scope).scale).toBe(1.5);
    expect(scope.getState(callZoomModel.$stageOrientation)).toBe("landscape");

    stubProperty(window, "innerWidth", 800);
    stubProperty(window, "innerHeight", 600);
    stubSize([620, 600], [1920, 1080]);
    act(() => resizeCallback?.());
    fireEvent(window, new Event("resize"));

    expect(scope.getState(callZoomModel.$stageOrientation)).toBe("landscape");
    expect(zoomOf(scope)).toEqual(ZOOM_RESET);
    expect(video).toHaveAttribute("data-zoomed", "false");
  });

  it("should drop the CSS variables once the video is no longer zoomable", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);
    await run(scope, callZoomModel.zoomInClicked);
    expect(video.style.getPropertyValue("--call-zoom-scale")).toBe("1.5");

    await run(scope, callFullscreenModel.fullscreenToggled);

    expect(video.style.getPropertyValue("--call-zoom-scale")).toBe("");
    expect(video.style.getPropertyValue("--call-zoom-x")).toBe("");
    expect(video).toHaveAttribute("data-zoomed", "false");
  });

  it("should not touch a video that is not zoomable", async () => {
    const scope = fork({ values: [[callZoomModel.$zoom, { scale: 2, offsetX: 5, offsetY: 5 }]] });
    const { video } = await renderZoomable(scope);

    expect(video.style.getPropertyValue("--call-zoom-scale")).toBe("");
    expect(video).toHaveAttribute("data-zoomed", "false");
    expect(scope.getState(callZoomModel.$stageGeometry)).toBeNull();
  });

  it("should offer the grab cursor on a zoomed screen only while the cursor is shown", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);
    expect(video).toHaveAttribute("data-grabbable", "false");

    await run(scope, callZoomModel.zoomInClicked);
    expect(video).toHaveAttribute("data-grabbable", "true");

    await act(async () => {
      await allSettled(callFullscreenModel.$controlsVisible, { scope, params: false });
    });
    expect(video).toHaveAttribute("data-grabbable", "false");
  });

  it("should zoom in on the wheel and keep the page from zooming", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);

    const notPrevented = wheelAt(video, -100);

    expect(notPrevented).toBe(false);
    expect(zoomOf(scope)).toEqual({ scale: Math.exp(0.2), offsetX: 0, offsetY: 0 });
  });

  it("should zoom in when two fingers spread", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);

    fireEvent.pointerDown(video, {
      pointerType: "touch",
      pointerId: 1,
      clientX: 600,
      clientY: 400,
    });
    fireEvent.pointerDown(video, {
      pointerType: "touch",
      pointerId: 2,
      clientX: 800,
      clientY: 400,
    });
    fireEvent.pointerMove(video, {
      pointerType: "touch",
      pointerId: 2,
      clientX: 900,
      clientY: 400,
    });

    expect(zoomOf(scope).scale).toBeCloseTo(1.5);
  });

  it("should move the zoomed screen with one pointer", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);
    await run(scope, callZoomModel.zoomInClicked);
    await run(scope, callZoomModel.zoomInClicked);

    fireEvent.pointerDown(video, {
      pointerType: "mouse",
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(video, {
      pointerType: "mouse",
      pointerId: 1,
      clientX: 150,
      clientY: 130,
    });
    fireEvent.pointerUp(video, { pointerType: "mouse", pointerId: 1, clientX: 150, clientY: 130 });
    fireEvent.pointerMove(video, {
      pointerType: "mouse",
      pointerId: 1,
      clientX: 300,
      clientY: 300,
    });

    expect(zoomOf(scope)).toEqual({ scale: 2, offsetX: 50, offsetY: 30 });
  });

  it("should not move the screen at 100%", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);

    fireEvent.pointerDown(video, {
      pointerType: "touch",
      pointerId: 1,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(video, {
      pointerType: "touch",
      pointerId: 1,
      clientX: 300,
      clientY: 200,
    });

    expect(zoomOf(scope)).toEqual(ZOOM_RESET);
  });

  it("should report the box and the picture size, and again on resize", async () => {
    const scope = createScope();
    await renderZoomable(scope);
    expect(scope.getState(callZoomModel.$stageGeometry)).toEqual({
      boxWidth: 1440,
      boxHeight: 810,
      videoWidth: 1920,
      videoHeight: 1080,
    });

    stubSize([1000, 700], [1280, 720]);
    act(() => resizeCallback?.());

    expect(scope.getState(callZoomModel.$stageGeometry)).toEqual({
      boxWidth: 1000,
      boxHeight: 700,
      videoWidth: 1280,
      videoHeight: 720,
    });
  });

  it("should zoom around the untransformed centre of a moved screen (regression)", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);
    await run(scope, callZoomModel.zoomInClicked);
    await run(scope, callZoomModel.zoomInClicked);
    await act(async () => {
      await allSettled(callZoomModel.panned, { scope, params: { dx: 100, dy: 0 } });
    });
    // The drawn video is scaled and moved; only its tile shows the layout box.
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      return this instanceof HTMLVideoElement
        ? DOMRect.fromRect({ x: -620, y: -405, width: 2880, height: 1620 })
        : DOMRect.fromRect({ x: 0, y: 0, width: 1440, height: 810 });
    });

    wheelAt(video, -100);

    // The pointer is over the layout centre, so the offset only grows with the scale.
    expect(zoomOf(scope).offsetX).toBeCloseTo(100 * Math.exp(0.2), 1);
  });

  it("should zoom on a desktop Safari trackpad pinch around the pointer", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);

    expect(fireGesture(video, "gesturestart", { scale: 1, clientX: 720, clientY: 405 })).toBe(
      false
    );
    fireGesture(video, "gesturechange", { scale: 1.5, clientX: 720, clientY: 405 });
    fireGesture(video, "gesturechange", { scale: 2, clientX: 720, clientY: 405 });

    expect(zoomOf(scope).scale).toBeCloseTo(2);
  });

  it("should leave an iOS pinch to the touch pointers, not count it twice", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);

    fireEvent.pointerDown(video, {
      pointerType: "touch",
      pointerId: 1,
      clientX: 600,
      clientY: 400,
    });
    fireEvent.pointerDown(video, {
      pointerType: "touch",
      pointerId: 2,
      clientX: 800,
      clientY: 400,
    });
    fireGesture(video, "gesturestart", { scale: 1, clientX: 700, clientY: 400 });
    fireGesture(video, "gesturechange", { scale: 3, clientX: 700, clientY: 400 });

    expect(zoomOf(scope)).toEqual(ZOOM_RESET);
  });

  it("should not zoom a video that is not laid out", async () => {
    const scope = createScope();
    const { video } = await renderZoomable(scope);
    Object.defineProperty(video, "offsetParent", { configurable: true, value: null });

    wheelAt(video, -100);

    expect(zoomOf(scope)).toEqual(ZOOM_RESET);
  });

  it("should forget the geometry and stop listening once unmounted", async () => {
    const scope = createScope();
    const { video, unmount } = await renderZoomable(scope);

    unmount();
    fireEvent.wheel(video, { deltaY: -100 });
    fireGesture(video, "gesturechange", { scale: 2, clientX: 720, clientY: 405 });

    expect(disconnect).toHaveBeenCalled();
    expect(scope.getState(callZoomModel.$stageGeometry)).toBeNull();
    expect(zoomOf(scope)).toEqual(ZOOM_RESET);
  });
});
