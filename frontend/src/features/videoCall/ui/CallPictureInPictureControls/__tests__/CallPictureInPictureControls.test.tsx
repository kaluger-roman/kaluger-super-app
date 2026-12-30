import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allSettled, createWatch } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  attachPipMedia,
  installPipMediaAdapter,
  endPipCall,
  openPipWindow,
  pipCallScope,
  renderPipComponent,
} from "../../../__tests__/FakePipCall";
import { callModel, callPictureInPictureLifecycleModel } from "../../../model";
import {
  installTransport,
  resetCallFlow,
  settleMicrotasks,
} from "../../../model/__tests__/callFlow";
import {
  createPictureInPictureWindow,
  installDocumentPictureInPicture,
} from "../../../model/__tests__/fakePictureInPicture";
import { createFakeStream, setTrackMutedBySystem } from "../../../model/__tests__/fakeWebrtc";
import { DEFAULT_SELF_MEDIA_STATE } from "../../../model/call.constants";
import { CallPictureInPictureControls } from "../CallPictureInPictureControls";

let opener: ReturnType<typeof createPictureInPictureWindow>;
let browser: ReturnType<typeof installDocumentPictureInPicture>;

beforeEach(() => {
  installPipMediaAdapter();
  installTransport();
  opener = createPictureInPictureWindow();
  browser = installDocumentPictureInPicture(opener.window);
});
afterEach(() => {
  browser.dispose();
  opener.dispose();
  resetCallFlow();
  vi.restoreAllMocks();
});

describe("CallPictureInPictureControls", () => {
  it("gates screen capture on support, ready media and the current document window", async () => {
    const scope = pipCallScope("connecting");
    const ticket = await openPipWindow(scope, opener.window);
    const share = vi.fn();
    const stop = createWatch({ unit: callModel.toggleScreenShare, scope, fn: share });
    renderPipComponent(scope, <CallPictureInPictureControls ticket={ticket} />);
    const button = () => screen.getByRole("button", { name: "Демонстрация экрана" });
    expect(screen.queryByRole("button", { name: "Демонстрация экрана" })).not.toBeInTheDocument();
    await act(async () => {
      await allSettled(callModel.screenShareSupportChecked, { scope, params: true });
    });
    expect(screen.getAllByRole("button")).toHaveLength(5);
    expect(button()).toBeDisabled();
    await act(async () => {
      await attachPipMedia(scope);
    });
    await userEvent.click(button());
    expect(share).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Вернуться к звонку" }));
    await userEvent.click(button());
    expect(share).toHaveBeenCalledTimes(1);
    stop();
    await act(async () => {
      await endPipCall(scope);
    });
  });

  it("provides four accessible buttons, allowing return and hangup before local media is ready", async () => {
    const scope = pipCallScope("connecting");
    const ticket = await openPipWindow(scope, opener.window);
    renderPipComponent(scope, <CallPictureInPictureControls ticket={ticket} />);
    expect(screen.getAllByRole("button")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Выключить микрофон" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Выключить камеру" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Завершить звонок" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Вернуться к звонку" }));
    await settleMicrotasks();
    expect(scope.getState(callPictureInPictureLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("connecting");
    await act(async () => {
      await endPipCall(scope);
    });
  });

  it("dispatches current microphone and camera commands through keyboard and click and reflects the chosen state", async () => {
    const scope = pipCallScope();
    await attachPipMedia(scope);
    const ticket = await openPipWindow(scope, opener.window);
    const microphone = vi.fn();
    const camera = vi.fn();
    const stopMic = createWatch({ unit: callModel.toggleMic, scope, fn: microphone });
    const stopCamera = createWatch({ unit: callModel.toggleCamera, scope, fn: camera });
    renderPipComponent(scope, <CallPictureInPictureControls ticket={ticket} />);
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole("button", { name: "Выключить микрофон" })).toHaveFocus();
    await user.keyboard(" ");
    expect(microphone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Выключить камеру" }));
    expect(camera).toHaveBeenCalledTimes(1);
    await act(async () => {
      await allSettled(callModel.selfMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, micOn: false, cameraOn: false },
      });
    });
    expect(screen.getByRole("button", { name: "Включить микрофон" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Включить камеру" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Завершить звонок" }));
    await settleMicrotasks();
    expect(scope.getState(callModel.$callPhase)).toBe("idle");
    expect(browser.current?.close).toHaveBeenCalledTimes(1);
    stopMic();
    stopCamera();
  }, 15_000);

  it("reports a selected microphone suspension and clears it when the feed returns", async () => {
    const scope = pipCallScope();
    const { local } = await attachPipMedia(scope);
    const ticket = await openPipWindow(scope, opener.window);
    renderPipComponent(scope, <CallPictureInPictureControls ticket={ticket} />);
    const mic = screen.getByRole("button", { name: "Выключить микрофон" });
    const status = "Микрофон временно недоступен";
    await act(async () => setTrackMutedBySystem(local.getAudioTracks()[0], true));
    expect(screen.getByRole("status", { name: status })).toBeVisible();
    expect(mic).toHaveAccessibleDescription(status);
    expect(mic).toBeEnabled();
    expect(scope.getState(callModel.$selfMediaState).micOn).toBe(true);
    await act(async () => setTrackMutedBySystem(local.getAudioTracks()[0], false));
    expect(screen.queryByRole("status", { name: status })).not.toBeInTheDocument();
    await act(async () => {
      await endPipCall(scope);
    });
  });

  it("reports a selected camera suspension even when the own screen is still shared", async () => {
    const scope = pipCallScope();
    const { local } = await attachPipMedia(scope);
    const display = createFakeStream(["video"]);
    await allSettled(callModel.screenStreamChanged, {
      scope,
      params: display as unknown as MediaStream,
    });
    await allSettled(callModel.selfMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: true },
    });
    const ticket = await openPipWindow(scope, opener.window);
    renderPipComponent(scope, <CallPictureInPictureControls ticket={ticket} />);
    const camera = screen.getByRole("button", { name: "Выключить камеру" });
    const status = "Камера временно недоступна";
    expect(screen.queryByRole("status", { name: status })).not.toBeInTheDocument();
    await act(async () => setTrackMutedBySystem(local.getVideoTracks()[0], true));
    expect(screen.getByRole("status", { name: status })).toBeVisible();
    expect(camera).toHaveAccessibleDescription(status);
    expect(camera).toBeEnabled();
    expect(scope.getState(callModel.$selfMediaState)).toMatchObject({
      cameraOn: true,
      screenSharing: true,
    });
    await act(async () => setTrackMutedBySystem(local.getVideoTracks()[0], false));
    expect(screen.queryByRole("status", { name: status })).not.toBeInTheDocument();
    expect(camera).toBeEnabled();
    await act(async () => {
      await endPipCall(scope);
    });
  });
});
