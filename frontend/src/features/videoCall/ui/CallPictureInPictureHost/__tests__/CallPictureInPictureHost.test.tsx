// @vitest-isolate: installs a browser API in the opener and renders a second document.
import { act, within } from "@testing-library/react";
import { allSettled, createWatch } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stubMediaPlayback } from "../../../__tests__/fakeMediaPlayback";
import {
  attachPipMedia,
  installPipMediaAdapter,
  endPipCall,
  pipCallScope,
  renderPipComponent,
} from "../../../__tests__/FakePipCall";
import {
  callModel,
  callPictureInPictureLifecycleModel,
  callPictureInPictureModel,
} from "../../../model";
import {
  installTransport,
  resetCallFlow,
  settleMicrotasks,
} from "../../../model/__tests__/callFlow";
import { installDocumentPictureInPicture } from "../../../model/__tests__/fakePictureInPicture";
import { CallPictureInPictureHost } from "../CallPictureInPictureHost";

let browser: ReturnType<typeof installDocumentPictureInPicture>;

beforeEach(() => {
  installPipMediaAdapter();
  installTransport();
  stubMediaPlayback();
  browser = installDocumentPictureInPicture(window);
});
afterEach(() => {
  browser.dispose();
  resetCallFlow();
  vi.restoreAllMocks();
});

describe("CallPictureInPictureHost", () => {
  it("renders live media and scope-bound controls in the actual secondary document, with its own styles", async () => {
    const scope = pipCallScope();
    const { remote, local } = await attachPipMedia(scope);
    const { container, unmount } = renderPipComponent(scope, <CallPictureInPictureHost />);
    const owner = scope.getState(callPictureInPictureModel.$owner);
    if (!owner) throw new Error("Expected a call window owner");
    const toggleMic = vi.fn();
    const unwatch = createWatch({ unit: callModel.toggleMic, scope, fn: toggleMic });
    await act(async () => {
      await allSettled(callPictureInPictureLifecycleModel.openRequested, { scope, params: owner });
    });
    const resource = browser.current;
    if (!resource) throw new Error("Expected a browser window");
    const document = resource.window.document;
    const pip = within(document.body);
    expect(container).toBeEmptyDOMElement();
    expect(pip.getByTestId("call-pip")).toBeInTheDocument();
    expect(pip.getByText("Мария Петрова")).toBeVisible();
    expect(pip.getByText("Вы")).toBeVisible();
    const peer = pip.getByLabelText("Видео: Мария Петрова") as HTMLVideoElement;
    const self = pip.getByLabelText("Видео: Вы") as HTMLVideoElement;
    expect(peer.ownerDocument).toBe(document);
    expect(peer.muted).toBe(true);
    expect(self.muted).toBe(true);
    expect((peer.srcObject as MediaStream).getVideoTracks()).toEqual(remote.getVideoTracks());
    expect((self.srcObject as MediaStream).getVideoTracks()).toEqual(local.getVideoTracks());
    expect(document.styleSheets.length).toBeGreaterThan(0);
    await act(async () => {
      pip.getByRole("button", { name: "Выключить микрофон" }).click();
      await settleMicrotasks();
    });
    expect(toggleMic).toHaveBeenCalledTimes(1);
    unwatch();
    unmount();
    expect(resource.close).toHaveBeenCalledTimes(1);
    expect(peer.srcObject).toBeNull();
    expect(self.srcObject).toBeNull();
    expect(document.body).toBeEmptyDOMElement();
    expect(scope.getState(callModel.$callPhase)).toBe("active");
    await endPipCall(scope);
  });

  it("unmounts the portal when the user closes only the secondary window", async () => {
    const scope = pipCallScope("connecting");
    renderPipComponent(scope, <CallPictureInPictureHost />);
    const owner = scope.getState(callPictureInPictureModel.$owner);
    if (!owner) throw new Error("Expected a call window owner");
    await act(async () => {
      await allSettled(callPictureInPictureLifecycleModel.openRequested, { scope, params: owner });
    });
    const resource = browser.current;
    if (!resource) throw new Error("Expected a browser window");
    const body = resource.window.document.body;
    expect(within(body).getByTestId("call-pip")).toBeInTheDocument();
    await act(async () => {
      resource.close();
      await settleMicrotasks();
    });
    expect(body).toBeEmptyDOMElement();
    expect(scope.getState(callPictureInPictureLifecycleModel.$status)).toBe("closed");
    expect(scope.getState(callModel.$callPhase)).toBe("connecting");
    await act(async () => {
      await endPipCall(scope);
    });
  });
});
