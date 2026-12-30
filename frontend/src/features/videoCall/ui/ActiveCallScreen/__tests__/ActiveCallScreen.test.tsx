import { ThemeProvider } from "@mui/material";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, fork } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { theme } from "@shared";

import { stubIndependentMediaPlayback } from "../../../__tests__/fakeMediaPlayback";
import { createDomMediaStream, installPipMediaAdapter } from "../../../__tests__/FakePipCall";
import {
  callFullscreenModel,
  callModel,
  callPictureInPictureLifecycleModel,
  callPictureInPictureModel,
  callPresenceModel,
  callResumeModel,
} from "../../../model";
import {
  createPictureInPictureWindow,
  installDocumentPictureInPicture,
} from "../../../model/__tests__/fakePictureInPicture";
import { createFakeTrack, setTrackMutedBySystem } from "../../../model/__tests__/fakeWebrtc";
import type { CallPhase } from "../../../model/call.types";
import { sendCallSignalFx } from "../../../model/callTransport.model";
import type { CallRole } from "../../../model/signaling.types";
import { resetWebRtcAdapter } from "../../../model/webrtc.helpers";
import type { PeerPresenceState } from "../../../videoCall.types";
import { ActiveCallScreen } from "../ActiveCallScreen";

const PEER_NAME = "Иван Смирнов";

const installTestPipMediaAdapter = () => {
  onTestFinished(resetWebRtcAdapter);
  installPipMediaAdapter();
};

type ScreenOptions = {
  callId?: string | null;
  peerSharing?: boolean;
  peerSharingSeparate?: boolean;
  peerCameraOn?: boolean;
  peerCameraAvailable?: boolean;
  selfSharing?: boolean;
  localScreen?: MediaStream | null;
  selfCameraOn?: boolean;
  phase?: CallPhase;
  fullscreen?: boolean;
  controlsVisible?: boolean;
  remoteStream?: MediaStream | null;
  role?: CallRole;
  peerPresence?: PeerPresenceState;
  mediaLost?: boolean;
  ownTransportLost?: boolean;
};

const ON_SCREEN: PeerPresenceState = {
  presence: "on_screen",
  audioSuspended: false,
  videoSuspended: false,
};

const renderScreen = ({
  callId = null,
  peerSharing = false,
  peerSharingSeparate,
  peerCameraOn = true,
  peerCameraAvailable = true,
  selfSharing = false,
  localScreen = null,
  selfCameraOn = true,
  phase = "active",
  fullscreen = false,
  controlsVisible = true,
  remoteStream = null,
  role = "tutor",
  peerPresence = ON_SCREEN,
  mediaLost = false,
  ownTransportLost = false,
}: ScreenOptions = {}) => {
  const scope = fork({
    handlers: [[sendCallSignalFx, () => undefined]],
    values: [
      [callModel.$callRole, role],
      [callModel.$callId, callId],
      [callPresenceModel.$peerPresence, peerPresence],
      [callPresenceModel.$mediaConnectionLost, mediaLost],
      [callResumeModel.$isOwnTransportLost, ownTransportLost],
      [callModel.$callPhase, phase],
      [callModel.$outgoingCallPeer, { name: PEER_NAME, role: "student" }],
      [
        callModel.$peerMediaState,
        {
          micOn: true,
          cameraOn: peerCameraOn,
          screenSharing: peerSharing,
          cameraAvailable: peerCameraAvailable,
          screenSharingSeparate: peerSharingSeparate,
        },
      ],
      [
        callModel.$selfMediaState,
        { micOn: true, cameraOn: selfCameraOn, screenSharing: selfSharing, cameraAvailable: true },
      ],
      [callModel.$remoteStream, remoteStream],
      [callModel.$screenStream, localScreen],
      [callFullscreenModel.$isFullscreen, fullscreen],
      [callFullscreenModel.$controlsVisible, controlsVisible],
    ],
  });
  const { container, unmount } = render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>
        <ActiveCallScreen />
        <div role="dialog">
          <button type="button">Диалог</button>
        </div>
      </ThemeProvider>
    </EffectorProvider>
  );
  const getRoot = () => container.querySelector("[data-fullscreen]");
  return { scope, getRoot, unmount };
};

const isFullscreen = (scope: ReturnType<typeof renderScreen>["scope"]) =>
  scope.getState(callFullscreenModel.$isFullscreen);

const tap = (target: Element, pointerId = 1, x = 200) => {
  const init = { pointerType: "touch", pointerId, clientX: x, clientY: 200 };
  fireEvent.pointerDown(target, init);
  fireEvent.pointerUp(target, init);
};

describe("ActiveCallScreen", () => {
  it("opens picture-in-picture from the header and leaves the same audio element and screen intact", async () => {
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    onTestFinished(() => {
      browser.dispose();
      opener.dispose();
    });
    const { scope } = renderScreen({ callId: "call-main-screen" });
    const owner = { callId: "call-main-screen", opener: opener.window };
    try {
      await act(async () => {
        await allSettled(callPictureInPictureModel.hostMounted, { scope, params: owner });
      });
      const audio = screen.getByTestId("peer-audio");
      await userEvent.click(screen.getByRole("button", { name: "Картинка в картинке" }));
      expect(browser.request).toHaveBeenCalledTimes(1);
      expect(screen.getAllByTestId("peer-audio")).toEqual([audio]);
      expect(isFullscreen(scope)).toBe(false);
    } finally {
      await act(async () => {
        await allSettled(callPictureInPictureModel.hostUnmounted, { scope, params: owner });
      });
    }
  });

  it("shows a denied picture-in-picture request together with the existing connecting status", async () => {
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    onTestFinished(() => {
      browser.dispose();
      opener.dispose();
    });
    browser.request.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
    const { scope } = renderScreen({ phase: "connecting", callId: "call-pip-denied" });
    const owner = { callId: "call-pip-denied", opener: opener.window };
    try {
      await act(async () => {
        await allSettled(callPictureInPictureModel.hostMounted, { scope, params: owner });
        await allSettled(callPictureInPictureLifecycleModel.openRequested, {
          scope,
          params: owner,
        });
      });
      expect(screen.getByRole("status")).toHaveTextContent("Соединение…");
      expect(screen.getByRole("status")).toHaveTextContent("Не удалось открыть");
      expect(scope.getState(callModel.$callPhase)).toBe("connecting");
    } finally {
      await act(async () => {
        await allSettled(callPictureInPictureModel.hostUnmounted, { scope, params: owner });
      });
    }
  });

  it("should shrink the own tile while the peer shares a screen", () => {
    renderScreen({ peerSharing: true });
    expect(screen.getByTestId("local-pip")).toHaveAttribute("data-compact", "true");
  });

  it("keeps the separate camera tiles while a legacy screen share is interrupted", () => {
    renderScreen({ peerSharing: true, mediaLost: true, fullscreen: true });
    expect(screen.getByTestId("local-pip")).toHaveAttribute("data-compact", "true");
    expect(screen.getByTestId("peer-camera")).toBeVisible();
    expect(screen.queryByText("Демонстрация экрана")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Увеличить" })).not.toBeInTheDocument();
  });

  it("should keep the regular own tile otherwise", () => {
    renderScreen();
    expect(screen.getByTestId("local-pip")).toHaveAttribute("data-compact", "false");
  });

  it("should show the connecting banner until media connects", () => {
    renderScreen({ phase: "connecting" });
    expect(screen.getByRole("status")).toHaveTextContent("Соединение…");
  });

  it("keeps a single connecting message while the attached peer stream has no video track", async () => {
    installTestPipMediaAdapter();
    const { scope } = renderScreen({ callId: "call-connecting", phase: "connecting" });
    const local = createDomMediaStream();
    local.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    local.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: local, remoteStream: createDomMediaStream() },
        });
      });
      expect(screen.getAllByText("Соединение…")).toHaveLength(1);
      expect(screen.getByRole("status")).toHaveTextContent("Соединение…");
    } finally {
      await act(async () => {
        await allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "call-connecting", role: "tutor" }, signal: null },
        });
      });
    }
  });

  it("resumes both incoming videos and audio with one continuation during screen sharing", async () => {
    installTestPipMediaAdapter();
    const playback = stubIndependentMediaPlayback();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const { scope } = renderScreen({
      callId: "blocked-display",
      peerSharing: true,
      peerSharingSeparate: true,
    });
    const make = (kinds: ("audio" | "video")[]) => {
      const stream = createDomMediaStream();
      for (const kind of kinds)
        stream.addTrack(createFakeTrack(kind) as unknown as MediaStreamTrack);
      return stream;
    };
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: make(["audio", "video"]), remoteStream: make(["audio", "video"]) },
        });
        await allSettled(callModel.$remoteScreenStream, { scope, params: make(["video"]) });
      });
      const resume = await screen.findByRole("button", { name: /продолжить звонок/i });
      expect(screen.getAllByRole("button", { name: /продолжить звонок/i })).toHaveLength(1);
      const screenVideo = screen.getByTestId("remote-stage").querySelector("video");
      const cameraVideo = screen.getByTestId("peer-camera").querySelector("video");
      expect(screenVideo?.paused).toBe(true);
      expect(cameraVideo?.paused).toBe(true);
      playback.allow();
      await userEvent.click(resume);
      expect(screenVideo?.paused).toBe(false);
      expect(cameraVideo?.paused).toBe(false);
      expect(screen.getByTestId("peer-audio")).toHaveProperty("paused", false);
      expect(screen.queryByRole("button", { name: /продолжить звонок/i })).not.toBeInTheDocument();
    } finally {
      await act(async () => {
        await allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "blocked-display", role: "tutor" }, signal: null },
        });
      });
    }
  });

  it("offers a continuation for blocked peer audio before a separate display arrives without a camera", async () => {
    installTestPipMediaAdapter();
    const playback = stubIndependentMediaPlayback();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const { scope } = renderScreen({
      callId: "audio-wait-display",
      peerSharing: true,
      peerSharingSeparate: true,
      peerCameraOn: false,
      peerCameraAvailable: false,
      selfCameraOn: false,
    });
    const remote = createDomMediaStream();
    remote.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: createDomMediaStream(), remoteStream: remote },
        });
      });
      const resume = await screen.findByRole("button", { name: /продолжить звонок/i });
      expect(
        within(screen.getByTestId("remote-stage")).queryByLabelText(/^Демонстрация экрана:/)
      ).not.toBeInTheDocument();
      playback.allow();
      await userEvent.click(resume);
      expect(screen.getByTestId("peer-audio")).toHaveProperty("paused", false);
    } finally {
      await act(async () => {
        await allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "audio-wait-display", role: "tutor" }, signal: null },
        });
      });
    }
  });

  it("shows a waiting display tile instead of duplicating the live peer camera", async () => {
    installTestPipMediaAdapter();
    const { scope } = renderScreen({
      callId: "call-display-wait",
      phase: "connecting",
      peerSharing: true,
      peerSharingSeparate: true,
    });
    const local = createDomMediaStream();
    const remote = createDomMediaStream();
    local.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: local, remoteStream: remote },
        });
      });
      const stage = screen.getByTestId("remote-stage");
      expect(within(stage).getByRole("status", { name: "Соединение…" })).toBeVisible();
      expect(stage.querySelector("video")).not.toBeVisible();
      expect(screen.getByTestId("peer-camera").querySelector("video")).toBeVisible();
    } finally {
      await act(async () => {
        await allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "call-display-wait", role: "tutor" }, signal: null },
        });
      });
    }
  });

  it("should not show the connecting banner once connected", () => {
    renderScreen();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("should tell that the own connection is being restored", () => {
    renderScreen({ ownTransportLost: true, phase: "connecting" });
    expect(screen.getByText("Восстанавливаем связь…")).toBeInTheDocument();
    expect(screen.queryByText("Соединение…")).not.toBeInTheDocument();
  });

  it("should tell the tutor that the student minimized the app", () => {
    renderScreen({
      role: "tutor",
      peerPresence: { presence: "background", audioSuspended: true, videoSuspended: true },
    });
    expect(screen.getByText("Ученик свернул приложение")).toBeInTheDocument();
    expect(
      screen.getByText("Микрофон ученика приостановлен — ученик свернул приложение")
    ).toBeInTheDocument();
  });

  it("keeps the interrupted peer status uncovered when only the own camera needs a continuation", async () => {
    installTestPipMediaAdapter();
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    const playback = stubIndependentMediaPlayback((element) => element.tagName === "AUDIO");
    const callId = "own-camera-blocked-peer-interrupted";
    const { scope } = renderScreen({
      callId,
      peerPresence: { presence: "background", audioSuspended: false, videoSuspended: true },
    });
    const local = createDomMediaStream();
    const remote = createDomMediaStream();
    local.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: local, remoteStream: remote },
        });
      });
      const peer = screen.getByTestId("remote-stage");
      const own = screen.getByTestId("local-pip");
      const prompt = await screen.findByRole("button", { name: /продолжить звонок/i });
      expect(screen.getAllByRole("button", { name: /продолжить звонок/i })).toEqual([prompt]);
      expect(within(peer).getByText("Ученик свернул приложение")).toBeVisible();
      expect(screen.getByTestId("peer-audio")).toHaveProperty("paused", false);
      expect(within(own).getByRole("button", { name: /продолжить звонок/i })).toBe(prompt);

      playback.allow();
      await userEvent.click(prompt);
      expect(own.querySelector("video")).toHaveProperty("paused", false);
      expect(within(peer).getByText("Ученик свернул приложение")).toBeVisible();
      expect(screen.queryByRole("button", { name: /продолжить звонок/i })).not.toBeInTheDocument();
    } finally {
      await act(async () => {
        await allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId, role: "tutor" }, signal: null },
        });
      });
    }
  });

  it("should never tell the student that the tutor minimized the app (FR-032)", () => {
    renderScreen({
      role: "student",
      peerPresence: { presence: "background", audioSuspended: true, videoSuspended: true },
    });
    expect(screen.queryByText(/свернул приложение/)).not.toBeInTheDocument();
    expect(screen.getByText("Восстанавливаем связь…")).toBeInTheDocument();
    expect(screen.getByText("Звук временно недоступен")).toBeInTheDocument();
  });

  it("should keep the peer's interruption and audio notice in fullscreen (regression)", () => {
    renderScreen({
      fullscreen: true,
      role: "tutor",
      peerSharing: true,
      peerPresence: { presence: "background", audioSuspended: true, videoSuspended: true },
    });

    expect(screen.getByText("Ученик свернул приложение")).toBeInTheDocument();
    expect(
      screen.getByText("Микрофон ученика приостановлен — ученик свернул приложение")
    ).toBeInTheDocument();
    expect(screen.queryByText("Демонстрация экрана")).not.toBeInTheDocument();
  });

  it("shows the peer audio interruption once in fullscreen during an outgoing display", () => {
    renderScreen({
      fullscreen: true,
      selfSharing: true,
      localScreen: createDomMediaStream(),
      role: "tutor",
      peerPresence: { presence: "background", audioSuspended: true, videoSuspended: false },
    });
    expect(screen.getByTestId("local-screen")).toBeVisible();
    expect(
      screen.getAllByText("Микрофон ученика приостановлен — ученик свернул приложение")
    ).toHaveLength(1);
  });

  it.each([true, false])(
    "shows the compact peer-camera availability during a display: %s",
    (available) => {
      renderScreen({
        selfSharing: true,
        localScreen: createDomMediaStream(),
        peerCameraOn: false,
        peerCameraAvailable: available,
      });
      expect(
        within(screen.getByTestId("remote-stage")).getByText(
          available ? "Камера выключена" : "Камера недоступна"
        )
      ).toBeVisible();
    }
  );

  it("should show the peer as reconnecting while the media of the call is lost", () => {
    renderScreen({ mediaLost: true });
    expect(screen.getByText("Восстанавливаем связь…")).toBeInTheDocument();
  });

  it("should show no interruption while the peer is on screen", () => {
    renderScreen();
    expect(screen.queryByText("Восстанавливаем связь…")).not.toBeInTheDocument();
    expect(screen.queryByText("Ученик свернул приложение")).not.toBeInTheDocument();
  });

  it("shows a known video interruption before peer presence changes and restores the same tile", async () => {
    installTestPipMediaAdapter();
    const { scope } = renderScreen({ callId: "call-interrupted" });
    const local = createDomMediaStream();
    const remote = createDomMediaStream();
    const peerCamera = createFakeTrack("video");
    remote.addTrack(peerCamera as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    local.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    local.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: local, remoteStream: remote },
        });
      });
      const stage = screen.getByTestId("remote-stage");
      const video = stage.querySelector("video");
      expect(video).toBeVisible();
      await act(async () => setTrackMutedBySystem(peerCamera, true));
      expect(within(stage).getByText("Восстанавливаем связь…")).toBeVisible();
      expect(video).not.toBeVisible();
      await act(async () => setTrackMutedBySystem(peerCamera, false));
      expect(within(stage).queryByText("Восстанавливаем связь…")).not.toBeInTheDocument();
      expect(stage.querySelector("video")).toBe(video);
      expect(video).toBeVisible();
    } finally {
      await act(async () => {
        await allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "call-interrupted", role: "tutor" }, signal: null },
        });
      });
    }
  });

  it("shows own microphone and camera interruptions in both regular and fullscreen controls", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    installTestPipMediaAdapter();
    const { scope } = renderScreen({ callId: "interrupted-own-devices" });
    const local = createDomMediaStream();
    const remote = createDomMediaStream();
    const camera = createFakeTrack("video");
    const mic = createFakeTrack("audio");
    local.addTrack(camera as unknown as MediaStreamTrack);
    local.addTrack(mic as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: local, remoteStream: remote },
        });
        setTrackMutedBySystem(camera, true);
        setTrackMutedBySystem(mic, true);
      });
      const cameraButton = () => screen.getByRole("button", { name: "Выключить камеру" });
      const micButton = () => screen.getByRole("button", { name: "Выключить микрофон" });
      expect(cameraButton()).toHaveAccessibleDescription("Камера временно недоступна");
      expect(micButton()).toHaveAccessibleDescription("Микрофон временно недоступен");
      fireEvent.click(screen.getByRole("button", { name: "Во весь экран" }));
      expect(cameraButton()).toHaveAccessibleDescription("Камера временно недоступна");
      expect(micButton()).toHaveAccessibleDescription("Микрофон временно недоступен");
      expect(cameraButton()).toBeEnabled();
      expect(micButton()).toBeEnabled();
      await act(async () => {
        setTrackMutedBySystem(camera, false);
        setTrackMutedBySystem(mic, false);
      });
      expect(cameraButton()).not.toHaveAttribute("aria-describedby");
      expect(micButton()).not.toHaveAttribute("aria-describedby");
    } finally {
      await act(async () => {
        const ending = allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "interrupted-own-devices", role: "tutor" }, signal: null },
        });
        await vi.runAllTimersAsync();
        await ending;
      });
    }
  });

  it.each([
    { source: "camera", status: "Камера временно недоступна" },
    { source: "screen", status: "Демонстрация экрана временно недоступна" },
  ])(
    "shows interruption of the own $source in the regular call and restores its preview",
    async ({ source, status }) => {
      installTestPipMediaAdapter();
      const { scope } = renderScreen({ callId: "interrupted-own-video" });
      const local = createDomMediaStream();
      const remote = createDomMediaStream();
      const camera = createFakeTrack("video");
      const display = createDomMediaStream();
      const displayTrack = createFakeTrack("video");
      local.addTrack(camera as unknown as MediaStreamTrack);
      local.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
      remote.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
      remote.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
      display.addTrack(displayTrack as unknown as MediaStreamTrack);
      try {
        await act(async () => {
          await allSettled(callModel.localMediaAttached, {
            scope,
            params: { localStream: local, remoteStream: remote },
          });
          if (source === "screen") {
            await allSettled(callModel.screenStreamChanged, { scope, params: display });
            await allSettled(callModel.selfMediaStateChanged, {
              scope,
              params: { ...scope.getState(callModel.$selfMediaState), screenSharing: true },
            });
          }
        });
        const tile = screen.getByTestId(source === "screen" ? "local-screen" : "local-pip");
        expect(screen.getByTestId("local-pip").querySelector("video")).toHaveAttribute(
          "data-mirrored",
          "true"
        );
        const video = tile.querySelector("video");
        const track = source === "screen" ? displayTrack : camera;
        expect(video).toBeVisible();
        await act(async () => setTrackMutedBySystem(track, true));
        expect(within(tile).getByRole("status", { name: status })).toBeVisible();
        expect(video).not.toBeVisible();
        expect(scope.getState(callModel.$selfMediaState).cameraOn).toBe(true);
        expect(scope.getState(callModel.$selfMediaState).screenSharing).toBe(source === "screen");
        await act(async () => setTrackMutedBySystem(track, false));
        expect(within(tile).queryByRole("status", { name: status })).not.toBeInTheDocument();
        expect(tile.querySelector("video")).toBe(video);
        expect(video).toBeVisible();
      } finally {
        await act(async () => {
          await allSettled(callModel.callTerminated, {
            scope,
            params: { address: { callId: "interrupted-own-video", role: "tutor" }, signal: null },
          });
        });
      }
    }
  );

  it("keeps the sharing layout and hides zoom controls while the peer's shared screen track is interrupted", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    installTestPipMediaAdapter();
    const { scope } = renderScreen({ callId: "call-interrupted-share", peerSharing: true });
    const local = createDomMediaStream();
    const remote = createDomMediaStream();
    const sharedScreen = createFakeTrack("video");
    remote.addTrack(sharedScreen as unknown as MediaStreamTrack);
    remote.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    local.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
    local.addTrack(createFakeTrack("audio") as unknown as MediaStreamTrack);
    try {
      await act(async () => {
        await allSettled(callModel.localMediaAttached, {
          scope,
          params: { localStream: local, remoteStream: remote },
        });
      });
      expect(screen.getByTestId("local-pip")).toHaveAttribute("data-compact", "true");
      expect(screen.getByText("Демонстрация экрана")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Во весь экран" }));
      expect(screen.getByRole("button", { name: "Увеличить" })).toBeVisible();
      await act(async () => setTrackMutedBySystem(sharedScreen, true));
      expect(screen.getByText("Восстанавливаем связь…")).toBeVisible();
      expect(screen.queryByText("Демонстрация экрана")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Увеличить" })).not.toBeInTheDocument();
      expect(isFullscreen(scope)).toBe(true);
      expect(screen.getByTestId("local-pip")).toBeVisible();
      expect(screen.getByTestId("peer-camera")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Свернуть" }));
      expect(screen.getByTestId("local-pip")).toHaveAttribute("data-compact", "true");
      await act(async () => setTrackMutedBySystem(sharedScreen, false));
      expect(screen.getByTestId("local-pip")).toHaveAttribute("data-compact", "true");
      expect(screen.getByText("Демонстрация экрана")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Во весь экран" }));
      expect(screen.getByRole("button", { name: "Увеличить" })).toBeVisible();
    } finally {
      await act(async () => {
        const ending = allSettled(callModel.callTerminated, {
          scope,
          params: { address: { callId: "call-interrupted-share", role: "tutor" }, signal: null },
        });
        await vi.runAllTimersAsync();
        await ending;
      });
    }
  });

  it("should drop the camera-off label from the compact own tile", () => {
    renderScreen({ peerSharing: true, selfCameraOn: false });
    expect(screen.queryByText("Камера выключена")).not.toBeInTheDocument();
  });

  it("should keep the camera-off label in the regular own tile", () => {
    renderScreen({ selfCameraOn: false });
    expect(screen.getByText("Камера выключена")).toBeInTheDocument();
  });

  it("should offer the fullscreen button in the regular view", () => {
    const { getRoot } = renderScreen();

    expect(screen.getByRole("button", { name: "Во весь экран" })).toBeInTheDocument();
    expect(screen.getAllByText(PEER_NAME)).toHaveLength(2);
    expect(screen.getByTestId("local-pip")).toBeInTheDocument();
    expect(getRoot()).toHaveAttribute("data-fullscreen", "false");
  });

  it("should give the whole window to the peer in the mode", async () => {
    const { getRoot } = renderScreen();

    await userEvent.click(screen.getByRole("button", { name: "Во весь экран" }));

    expect(getRoot()).toHaveAttribute("data-fullscreen", "true");
    expect(screen.queryByTestId("local-pip")).not.toBeInTheDocument();
    expect(screen.getAllByText(PEER_NAME)).toHaveLength(1);
    expect(screen.getByTestId("fullscreen-controls")).toContainElement(screen.getByText(PEER_NAME));
    expect(screen.getByRole("button", { name: "Свернуть" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Во весь экран" })).not.toBeInTheDocument();
  });

  it("should keep the peer's video element across the mode switch (regression: no remount)", async () => {
    renderScreen({ remoteStream: new MediaStream() });
    const video = screen.getByTestId("remote-stage").querySelector("video");
    expect(video).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Во весь экран" }));
    expect(screen.getByTestId("remote-stage").querySelector("video")).toBe(video);

    await userEvent.click(screen.getByRole("button", { name: "Свернуть" }));
    expect(screen.getByTestId("remote-stage").querySelector("video")).toBe(video);
  });

  it("should play the peer's voice from one audio element kept across the mode switch", async () => {
    renderScreen({ remoteStream: new MediaStream() });
    const audio = screen.getByTestId("peer-audio");
    expect(screen.getByTestId("remote-stage")).not.toContainElement(audio);

    await userEvent.click(screen.getByRole("button", { name: "Во весь экран" }));
    expect(screen.getByTestId("peer-audio")).toBe(audio);

    await userEvent.click(screen.getByRole("button", { name: "Свернуть" }));
    expect(screen.getByTestId("peer-audio")).toBe(audio);
  });

  it("should leave the mode on Escape", async () => {
    const { scope } = renderScreen({ fullscreen: true });

    await userEvent.keyboard("{Escape}");

    expect(isFullscreen(scope)).toBe(false);
  });

  it("should take Escape from a dialog left open under the call screen (regression)", async () => {
    const { scope } = renderScreen({ fullscreen: true });
    const dialog = screen.getByRole("dialog");
    const dialogKeyDown = vi.fn();
    dialog.addEventListener("keydown", dialogKeyDown);
    act(() => screen.getByRole("button", { name: "Диалог" }).focus());

    await userEvent.keyboard("{Escape}");

    expect(isFullscreen(scope)).toBe(false);
    expect(dialogKeyDown).not.toHaveBeenCalled();
  });

  it("should do nothing on Escape in the regular view", async () => {
    const { scope, getRoot } = renderScreen();

    await userEvent.keyboard("{Escape}");

    expect(isFullscreen(scope)).toBe(false);
    expect(getRoot()).toHaveAttribute("data-fullscreen", "false");
  });

  it("should switch the mode on a double click on the video", async () => {
    const { scope } = renderScreen();

    await userEvent.dblClick(screen.getByTestId("remote-stage"));
    expect(isFullscreen(scope)).toBe(true);

    await userEvent.dblClick(screen.getByTestId("remote-stage"));
    expect(isFullscreen(scope)).toBe(false);
  });

  it.each(["mouse", "touch"])(
    "switches fullscreen from the separate peer camera during incoming sharing by %s",
    async (pointer) => {
      installTestPipMediaAdapter();
      const callId = "double-press-peer-camera";
      const { scope } = renderScreen({ callId, peerSharing: true, peerSharingSeparate: true });
      const remote = createDomMediaStream();
      remote.addTrack(createFakeTrack("video") as unknown as MediaStreamTrack);
      try {
        await act(async () => {
          await allSettled(callModel.localMediaAttached, {
            scope,
            params: { localStream: createDomMediaStream(), remoteStream: remote },
          });
        });
        const camera = screen.getByTestId("peer-camera").querySelector("video");
        if (!camera) throw new Error("Expected the separate peer camera");
        expect(camera).toBeVisible();
        for (const fullscreen of [true, false]) {
          if (pointer === "mouse") await userEvent.dblClick(camera);
          else {
            tap(camera);
            tap(camera);
          }
          expect(isFullscreen(scope)).toBe(fullscreen);
        }
      } finally {
        await act(async () => {
          await allSettled(callModel.callTerminated, {
            scope,
            params: { address: { callId, role: "tutor" }, signal: null },
          });
        });
      }
    }
  );

  it("should not switch back when the second press of a double click on the button hits the video", () => {
    const { scope } = renderScreen();
    const button = screen.getByRole("button", { name: "Во весь экран" });

    fireEvent.pointerDown(button, { pointerType: "mouse" });
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByTestId("remote-stage"), { pointerType: "mouse" });
    fireEvent.doubleClick(screen.getByTestId("remote-stage"));

    expect(isFullscreen(scope)).toBe(true);
  });

  it("should switch the mode on a double tap and not on a single one", () => {
    const { scope } = renderScreen();
    const stage = screen.getByTestId("remote-stage");

    tap(stage);
    expect(isFullscreen(scope)).toBe(false);

    tap(stage);
    expect(isFullscreen(scope)).toBe(true);

    tap(stage);
    tap(stage);
    expect(isFullscreen(scope)).toBe(false);
  });

  it("should not take a two-finger touch for a double tap", () => {
    const { scope } = renderScreen();
    const stage = screen.getByTestId("remote-stage");

    for (let round = 0; round < 2; round += 1) {
      fireEvent.pointerDown(stage, { pointerType: "touch", pointerId: 1, clientX: 100 });
      fireEvent.pointerDown(stage, { pointerType: "touch", pointerId: 2, clientX: 110 });
      fireEvent.pointerUp(stage, { pointerType: "touch", pointerId: 1, clientX: 100 });
      fireEvent.pointerUp(stage, { pointerType: "touch", pointerId: 2, clientX: 110 });
    }

    expect(isFullscreen(scope)).toBe(false);
  });

  it("should ignore the double click a phone synthesizes after a double tap", () => {
    const { scope } = renderScreen();
    const stage = screen.getByTestId("remote-stage");

    tap(stage);
    tap(stage);
    fireEvent.doubleClick(stage);

    expect(isFullscreen(scope)).toBe(true);
  });

  it("should keep the connecting banner in the mode", () => {
    renderScreen({ phase: "connecting", fullscreen: true });

    expect(screen.getByRole("status")).toHaveTextContent("Соединение…");
  });

  it("should hide the cursor while the controls are hidden", () => {
    const { getRoot } = renderScreen({ fullscreen: true, controlsVisible: false });

    expect(getRoot()).toHaveAttribute("data-cursor-hidden", "true");
  });

  it("should bring the controls back on a mouse move but not on a finger move", () => {
    const { getRoot } = renderScreen({ fullscreen: true, controlsVisible: false });
    const root = getRoot() as Element;

    fireEvent.pointerMove(root, { pointerType: "touch" });
    expect(screen.getByTestId("fullscreen-controls")).toHaveAttribute("data-visible", "false");

    fireEvent.pointerMove(root, { pointerType: "mouse" });
    expect(screen.getByTestId("fullscreen-controls")).toHaveAttribute("data-visible", "true");
    expect(root).toHaveAttribute("data-cursor-hidden", "false");
  });

  it("should bring the controls back on a tap", () => {
    const { scope, getRoot } = renderScreen({ fullscreen: true, controlsVisible: false });

    fireEvent.pointerDown(getRoot() as Element, { pointerType: "touch" });
    expect(scope.getState(callFullscreenModel.$controlsVisible)).toBe(true);
  });

  it("should bring the controls back on a key press inside the call screen", () => {
    const { scope } = renderScreen({ fullscreen: true, controlsVisible: false });

    fireEvent.keyDown(screen.getByTestId("remote-stage"), { key: "Shift" });

    expect(scope.getState(callFullscreenModel.$controlsVisible)).toBe(true);
  });

  it("should bring the controls back on a wheel turn", () => {
    const { scope } = renderScreen({ fullscreen: true, controlsVisible: false });

    fireEvent.wheel(screen.getByTestId("remote-stage"), { deltaY: -100 });

    expect(scope.getState(callFullscreenModel.$controlsVisible)).toBe(true);
  });

  it("should keep the page from zooming in the mode, and only then", () => {
    const { unmount } = renderScreen({ fullscreen: true });
    const bar = screen.getByRole("button", { name: "Свернуть" });

    // happy-dom's WheelEvent has no ctrlKey, so the wheel is built by hand.
    const wheel = (ctrlKey: boolean) =>
      bar.dispatchEvent(
        Object.assign(new Event("wheel", { bubbles: true, cancelable: true }), { ctrlKey })
      );

    expect(wheel(true)).toBe(false);
    expect(wheel(false)).toBe(true);
    expect(bar.dispatchEvent(new Event("gesturechange", { bubbles: true, cancelable: true }))).toBe(
      false
    );
    unmount();

    renderScreen();
    expect(
      document.body.dispatchEvent(new Event("gesturechange", { bubbles: true, cancelable: true }))
    ).toBe(true);
  });

  it.each([
    ["touch", false],
    ["mouse", true],
  ])("should let controls revealed by a %s press take presses: %s", (pointerType, interactive) => {
    const { scope, getRoot } = renderScreen({ fullscreen: true, controlsVisible: false });

    fireEvent.pointerDown(getRoot() as Element, { pointerType });

    expect(scope.getState(callFullscreenModel.$controlsInteractive)).toBe(interactive);
  });

  it("should hold off the regular call buttons after a double-tap exit", () => {
    const { scope } = renderScreen({ fullscreen: true });

    tap(screen.getByTestId("remote-stage"));
    tap(screen.getByTestId("remote-stage"));

    expect(isFullscreen(scope)).toBe(false);
    expect(screen.getByTestId("call-controls")).toHaveAttribute("data-interactive", "false");
  });

  it("should keep the regular call buttons pressable after an Escape exit", async () => {
    const { scope } = renderScreen({ fullscreen: true });

    await userEvent.keyboard("{Escape}");

    expect(isFullscreen(scope)).toBe(false);
    expect(screen.getByTestId("call-controls")).toHaveAttribute("data-interactive", "true");
  });
});
