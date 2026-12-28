import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, createWatch } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stubMediaPlayback } from "../../../__tests__/fakeMediaPlayback";
import type { MediaPlaybackStub } from "../../../__tests__/fakeMediaPlayback";
import {
  attachPipMedia,
  installPipMediaAdapter,
  endPipCall,
  openPipWindow,
  pipCallScope,
  renderPipComponent,
} from "../../../__tests__/FakePipCall";
import { callPictureInPictureMediaModel, peerAudioModel } from "../../../model";
import { installTransport, resetCallFlow } from "../../../model/__tests__/callFlow";
import {
  createPictureInPictureWindow,
  installDocumentPictureInPicture,
} from "../../../model/__tests__/fakePictureInPicture";
import { CallPictureInPictureTile } from "../CallPictureInPictureTile";

let opener: ReturnType<typeof createPictureInPictureWindow>;
let browser: ReturnType<typeof installDocumentPictureInPicture>;
let playback: MediaPlaybackStub;

beforeEach(() => {
  installPipMediaAdapter();
  installTransport();
  playback = stubMediaPlayback();
  opener = createPictureInPictureWindow();
  browser = installDocumentPictureInPicture(opener.window);
});
afterEach(() => {
  browser.dispose();
  opener.dispose();
  resetCallFlow();
  vi.restoreAllMocks();
});

describe("CallPictureInPictureTile", () => {
  it("offers continuation when the muted video is blocked and asks the current call to resume its single audio", async () => {
    const scope = pipCallScope();
    await attachPipMedia(scope);
    const ticket = await openPipWindow(scope, opener.window);
    const peer = scope.getState(callPictureInPictureMediaModel.$peerTile);
    const continuation = vi.fn();
    const unwatch = createWatch({
      unit: peerAudioModel.continueCallClicked,
      scope,
      fn: continuation,
    });
    playback.blockNextPlay();
    renderPipComponent(scope, <CallPictureInPictureTile participant={peer} ticket={ticket} />);
    const button = await screen.findByRole("button", { name: "Продолжить звонок" });
    await userEvent.click(button);
    expect(playback.play).toHaveBeenCalledTimes(2);
    expect(continuation).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Продолжить звонок" })).not.toBeInTheDocument();
    const video = screen.getByLabelText("Видео: Мария Петрова") as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute("disablepictureinpicture");
    unwatch();
    await endPipCall(scope);
  });

  it("provides continuation for blocked peer sound even when video is missing", async () => {
    const scope = pipCallScope("connecting");
    const ticket = await openPipWindow(scope, opener.window);
    const peer = scope.getState(callPictureInPictureMediaModel.$peerTile);
    await allSettled(peerAudioModel.peerAudioBlocked, { scope });
    renderPipComponent(scope, <CallPictureInPictureTile participant={peer} ticket={ticket} />);
    expect(screen.getByRole("button", { name: "Продолжить звонок" })).toBeVisible();
    expect(screen.queryByLabelText("Видео: Мария Петрова")).not.toBeInTheDocument();
    await act(async () => {
      await endPipCall(scope);
    });
  });
});
