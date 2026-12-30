import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, createWatch } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stubIndependentMediaPlayback } from "../../../__tests__/fakeMediaPlayback";
import {
  attachPipMedia,
  installPipMediaAdapter,
  endPipCall,
  openPipWindow,
  pipCallScope,
  renderPipComponent,
} from "../../../__tests__/FakePipCall";
import { peerAudioModel } from "../../../model";
import { installTransport, resetCallFlow } from "../../../model/__tests__/callFlow";
import {
  createPictureInPictureWindow,
  installDocumentPictureInPicture,
} from "../../../model/__tests__/fakePictureInPicture";
import { CallPictureInPicture } from "../../CallPictureInPicture";

let opener: ReturnType<typeof createPictureInPictureWindow>;
let browser: ReturnType<typeof installDocumentPictureInPicture>;
let playback: ReturnType<typeof stubIndependentMediaPlayback>;

beforeEach(() => {
  installPipMediaAdapter();
  installTransport();
  playback = stubIndependentMediaPlayback(
    (element) => element.getAttribute("aria-label") === "Видео: Вы"
  );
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
    const continuation = vi.fn();
    const unwatch = createWatch({
      unit: peerAudioModel.continueCallClicked,
      scope,
      fn: continuation,
    });
    renderPipComponent(scope, <CallPictureInPicture ticket={ticket} />);
    const button = await screen.findByRole("button", { name: "Продолжить звонок" });
    const video = screen.getByLabelText("Видео: Мария Петрова") as HTMLVideoElement;
    expect(
      within(screen.getByTestId("pip-peer-tile")).getByRole("button", { name: "Продолжить звонок" })
    ).toBe(button);
    expect(video.paused).toBe(true);
    playback.allow();
    await userEvent.click(button);
    expect(playback.play.mock.instances.filter((instance) => instance === video)).toHaveLength(2);
    expect(video.paused).toBe(false);
    expect(continuation).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Продолжить звонок" })).not.toBeInTheDocument();
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute("disablepictureinpicture");
    unwatch();
    await endPipCall(scope);
  });

  it("provides continuation for blocked peer sound even when video is missing", async () => {
    const scope = pipCallScope("connecting");
    const ticket = await openPipWindow(scope, opener.window);
    await allSettled(peerAudioModel.peerAudioBlocked, { scope });
    const continuation = vi.fn();
    const unwatch = createWatch({
      unit: peerAudioModel.continueCallClicked,
      scope,
      fn: continuation,
    });
    renderPipComponent(scope, <CallPictureInPicture ticket={ticket} />);
    expect(screen.getByRole("button", { name: "Продолжить звонок" })).toBeVisible();
    expect(screen.queryByLabelText("Видео: Мария Петрова")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Продолжить звонок" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Продолжить звонок" }));
    expect(continuation).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Продолжить звонок" })).not.toBeInTheDocument();
    unwatch();
    await act(async () => {
      await endPipCall(scope);
    });
  });
});
