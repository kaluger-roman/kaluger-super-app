// @vitest-isolate: installs a document Picture-in-Picture API on the opener.
import { ThemeProvider } from "@mui/material";
import { act, render, screen, within } from "@testing-library/react";
import { allSettled, fork } from "effector";
import { Provider as EffectorProvider } from "effector-react";
import { describe, expect, it, onTestFinished } from "vitest";

import { ABOVE_MODAL_Z_OFFSET, theme } from "@shared";

import {
  callModel,
  callPictureInPictureLifecycleModel,
  callPictureInPictureModel,
  callScreenModel,
} from "../../../model";
import { installDocumentPictureInPicture } from "../../../model/__tests__/fakePictureInPicture";
import type { CallPhase } from "../../../model/call.types";
import { CallOverlay } from "../CallOverlay";

// The app's full-screen blocking spinner (App.styled `ModalBackdrop`) uses this layer.
const BLOCKING_OVERLAY_Z_INDEX = theme.zIndex.modal + ABOVE_MODAL_Z_OFFSET.blockingOverlay;

const zIndexOf = (element: Element | null): number =>
  element ? Number(getComputedStyle(element).zIndex) : Number.NaN;

const fixedAncestorOf = (element: Element): Element | null => {
  let current: Element | null = element;
  while (current && getComputedStyle(current).position !== "fixed") {
    current = current.parentElement;
  }
  return current;
};

const renderOverlay = (
  phase: CallPhase,
  shown: CallPhase = phase,
  callId: string | null = null
) => {
  const scope = fork({
    values: [
      [callModel.$callPhase, phase],
      [callModel.$callId, callId],
      [callModel.$callRole, callId ? "tutor" : null],
      [callScreenModel.$shownCallPhase, shown],
      [
        callModel.$incomingCall,
        { callId: "call-1", callerName: "Анна Петрова", role: "tutor", lesson: null },
      ],
      [callModel.$outgoingCallPeer, { name: "Иван Смирнов", role: "student" }],
    ],
  });
  const view = render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>
        <CallOverlay />
      </ThemeProvider>
    </EffectorProvider>
  );
  return { ...view, scope };
};

describe("CallOverlay", () => {
  it("mounts one call-owned portal beside the active screen and removes it when the call ends", async () => {
    const browser = installDocumentPictureInPicture(window);
    onTestFinished(browser.dispose);
    const { scope } = renderOverlay("active", "active", "call-overlay");
    const owner = scope.getState(callPictureInPictureModel.$owner);
    if (!owner) throw new Error("Expected a call window owner");
    await act(async () => {
      await allSettled(callPictureInPictureLifecycleModel.openRequested, { scope, params: owner });
    });
    const resource = browser.current;
    if (!resource) throw new Error("Expected a window");
    expect(within(resource.window.document.body).getByTestId("call-pip")).toBeInTheDocument();
    expect(screen.getAllByTestId("peer-audio")).toHaveLength(1);
    await act(async () => {
      await allSettled(callModel.callTerminated, {
        scope,
        params: { address: { callId: "call-overlay", role: "tutor" }, signal: null },
      });
    });
    expect(resource.close).toHaveBeenCalledTimes(1);
    expect(resource.window.document.body).toBeEmptyDOMElement();
    expect(screen.queryByTestId("peer-audio")).not.toBeInTheDocument();
  });

  it("should render nothing while there is no call", () => {
    const { container } = renderOverlay("idle");
    expect(container).toBeEmptyDOMElement();
  });

  it("should show the incoming call modal while ringing", () => {
    renderOverlay("incoming");
    expect(screen.getByText("Входящий вызов")).toBeInTheDocument();
  });

  it("should not flash the dialing screen before the server confirmed the call rings", () => {
    const { container } = renderOverlay("outgoing", "idle");
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: "Отменить вызов" })).not.toBeInTheDocument();
  });

  it("should show the dialing overlay for an outgoing call", () => {
    renderOverlay("outgoing");
    expect(screen.getByText("Иван Смирнов")).toBeInTheDocument();
    expect(screen.queryByText("Входящий вызов")).not.toBeInTheDocument();
  });

  it("should show the call controls once the call is active", () => {
    renderOverlay("active");
    expect(screen.getByRole("button", { name: /завершить/i })).toBeInTheDocument();
  });

  it("should show the call screen while the call is still connecting", () => {
    renderOverlay("connecting");
    expect(screen.getByRole("button", { name: /завершить/i })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Соединение…");
  });

  it("should render the call screen outside the app tree, at the document body", () => {
    const { container } = renderOverlay("outgoing");
    expect(container).toBeEmptyDOMElement();
    expect(document.body).toHaveTextContent("Иван Смирнов");
  });

  it("should keep the incoming call above the app's blocking overlay", () => {
    renderOverlay("incoming");
    const dialogRoot = screen.getByRole("dialog").closest(".MuiDialog-root");
    expect(zIndexOf(dialogRoot)).toBeGreaterThan(BLOCKING_OVERLAY_Z_INDEX);
  });

  it("should keep the call screen above the app's blocking overlay", () => {
    renderOverlay("active");
    const callScreen = fixedAncestorOf(screen.getByRole("button", { name: /завершить/i }));
    expect(zIndexOf(callScreen)).toBeGreaterThan(BLOCKING_OVERLAY_Z_INDEX);
  });
});
