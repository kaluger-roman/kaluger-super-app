// @vitest-isolate: the permission retry exercises unscoped WebRTC sessions.
import { ThemeProvider } from "@mui/material";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { allSettled } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notificationsModel, theme } from "@shared";

import { stubMediaPlayback } from "../../../__tests__/fakeMediaPlayback";
import {
  attachPipMedia,
  createDomMediaStream,
  installPipMediaAdapter,
  endPipCall,
  openPipWindow,
  pipCallScope,
  renderPipComponent,
} from "../../../__tests__/FakePipCall";
import {
  callModel,
  callPictureInPictureLifecycleModel,
  callPictureInPictureModel,
} from "../../../model";
import {
  connectCallerSession,
  installTransport,
  resetCallFlow,
  settleMicrotasks,
} from "../../../model/__tests__/callFlow";
import {
  createPictureInPictureWindow,
  installDocumentPictureInPicture,
} from "../../../model/__tests__/fakePictureInPicture";
import {
  createFakeAdapter,
  createFakeStream,
  setTrackMutedBySystem,
} from "../../../model/__tests__/fakeWebrtc";
import { readStore } from "../../../model/__tests__/storeProbe";
import {
  CAMERA_FAILED_TEXT,
  DEFAULT_PEER_MEDIA_STATE,
  DEFAULT_SELF_MEDIA_STATE,
} from "../../../model/call.constants";
import { setWebRtcAdapter } from "../../../model/webrtc.helpers";
import { CallPictureInPicture } from "../CallPictureInPicture";

let opener: ReturnType<typeof createPictureInPictureWindow>;
let browser: ReturnType<typeof installDocumentPictureInPicture>;

beforeEach(() => {
  installPipMediaAdapter();
  installTransport();
  stubMediaPlayback();
  opener = createPictureInPictureWindow();
  browser = installDocumentPictureInPicture(opener.window);
});
afterEach(() => {
  browser.dispose();
  opener.dispose();
  resetCallFlow();
  notificationsModel.hideNotification();
  vi.restoreAllMocks();
});

describe("CallPictureInPicture", () => {
  it("keeps both named tiles through connecting, camera changes and detected interruption", async () => {
    const scope = pipCallScope("connecting");
    const ticket = await openPipWindow(scope, opener.window);
    renderPipComponent(scope, <CallPictureInPicture ticket={ticket} />);
    const peer = screen.getByTestId("pip-peer-tile");
    const self = screen.getByTestId("pip-self-tile");
    expect(within(peer).getByText("Мария Петрова")).toBeVisible();
    expect(within(self).getByText("Вы")).toBeVisible();
    expect(within(screen.getByTestId("pip-controls")).getAllByRole("button")).toHaveLength(4);
    await act(async () => {
      await attachPipMedia(scope);
    });
    expect(within(peer).getByLabelText("Видео: Мария Петрова")).toBeInTheDocument();
    expect(within(self).getByLabelText("Видео: Вы")).toHaveAttribute("data-mirrored", "true");
    await act(async () => {
      await allSettled(callModel.selfMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, cameraOn: false },
      });
    });
    expect(within(self).getByText("Камера выключена")).toBeVisible();
    expect(within(self).queryByLabelText("Видео: Вы")).not.toBeInTheDocument();
    expect(within(peer).getByLabelText("Видео: Мария Петрова")).toBeInTheDocument();
    expect(screen.getByTestId("pip-self-tile")).toBe(self);
    await act(async () => {
      await endPipCall(scope);
    });
  });

  it("keeps camera denial visible in the floating window and clears it after a successful retry", async () => {
    let cameraAllowed = false;
    const adapter = createFakeAdapter({
      getUserMedia: async (constraints) => {
        if (constraints.video && !cameraAllowed)
          throw new DOMException("Denied", "NotAllowedError");
        return createFakeStream(constraints.video ? ["video"] : ["audio"]);
      },
    });
    setWebRtcAdapter({ ...adapter, createMediaStream: createDomMediaStream });
    await connectCallerSession("call-pip-denied");
    const owner = { callId: "call-pip-denied", opener: opener.window };
    callPictureInPictureModel.hostMounted(owner);
    callPictureInPictureLifecycleModel.openRequested(owner);
    await settleMicrotasks();
    const ticket = readStore(callPictureInPictureLifecycleModel.$openWindow)?.ticket;
    if (!ticket) throw new Error("Expected a window");
    render(
      <ThemeProvider theme={theme}>
        <CallPictureInPicture ticket={ticket} />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Включить камеру" }));
    await act(settleMicrotasks);
    expect(screen.getByText(CAMERA_FAILED_TEXT)).toBeVisible();
    expect(screen.getByRole("button", { name: "Вернуться к звонку" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Включить камеру" })).toBeEnabled();
    cameraAllowed = true;
    fireEvent.click(screen.getByRole("button", { name: "Включить камеру" }));
    await act(settleMicrotasks);
    expect(screen.getByLabelText("Видео: Вы")).toBeVisible();
    expect(screen.queryByText(CAMERA_FAILED_TEXT)).not.toBeInTheDocument();
    await act(async () => {
      callModel.hangUp();
      await settleMicrotasks();
    });
  }, 15_000);

  it("gives either screen share the active large tile and restores the camera choice when sharing ends", async () => {
    const scope = pipCallScope();
    const { remote } = await attachPipMedia(scope);
    const ticket = await openPipWindow(scope, opener.window);
    renderPipComponent(scope, <CallPictureInPicture ticket={ticket} />);
    const tiles = screen.getByTestId("pip-tiles");
    const self = screen.getByTestId("pip-self-tile");
    const peer = screen.getByTestId("pip-peer-tile");
    const display = createFakeStream(["video"]);
    await act(async () => {
      await allSettled(callModel.screenStreamChanged, {
        scope,
        params: display as unknown as MediaStream,
      });
      await allSettled(callModel.selfMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: true, cameraOn: false },
      });
    });
    expect(tiles).toHaveAttribute("data-share-side", "self");
    const selfVideo = within(self).getByLabelText("Демонстрация экрана: Вы") as HTMLVideoElement;
    expect((selfVideo.srcObject as MediaStream).getVideoTracks()).toEqual(display.getVideoTracks());
    expect(selfVideo).toHaveAttribute("data-mirrored", "false");
    await act(async () => {
      await allSettled(callModel.screenStreamChanged, { scope, params: null });
      await allSettled(callModel.selfMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: false, cameraOn: false },
      });
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: { ...DEFAULT_PEER_MEDIA_STATE, screenSharing: true },
      });
    });
    expect(tiles).toHaveAttribute("data-share-side", "peer");
    expect(within(self).getByText("Камера выключена")).toBeVisible();
    const peerVideo = within(peer).getByLabelText("Демонстрация экрана: Мария Петрова");
    expect(peerVideo).toHaveAttribute("data-mirrored", "false");
    await act(async () => {
      setTrackMutedBySystem(remote.getVideoTracks()[0], true);
    });
    expect(
      within(peer).queryByLabelText("Демонстрация экрана: Мария Петрова")
    ).not.toBeInTheDocument();
    await act(async () => {
      setTrackMutedBySystem(remote.getVideoTracks()[0], false);
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: DEFAULT_PEER_MEDIA_STATE,
      });
    });
    expect(tiles).toHaveAttribute("data-share-side", "none");
    expect(within(peer).getByLabelText("Видео: Мария Петрова")).toBeVisible();
    expect(within(self).getByText("Камера выключена")).toBeVisible();
    await act(async () => {
      await endPipCall(scope);
    });
  });
});
