import type { ReactNode } from "react";

import { ThemeProvider } from "@mui/material";
import { render } from "@testing-library/react";
import { allSettled, fork } from "effector";
import type { Scope } from "effector";
import { Provider as EffectorProvider } from "effector-react";

import { theme } from "@shared";

import { callModel, callPictureInPictureLifecycleModel, callPictureInPictureModel } from "../model";
import { createFakeAdapter, createFakeStream } from "../model/__tests__/fakeWebrtc";
import type { CallPhase } from "../model/call.types";
import { setWebRtcAdapter } from "../model/webrtc.helpers";

// Happy DOM implements the track-specific accessors but omits MediaStream.getTracks().
export const createDomMediaStream = (): MediaStream => {
  const stream = new MediaStream();
  Object.defineProperty(stream, "getTracks", {
    value: () => [...stream.getAudioTracks(), ...stream.getVideoTracks()],
  });
  return stream;
};

export const installPipMediaAdapter = () =>
  setWebRtcAdapter({ ...createFakeAdapter(), createMediaStream: createDomMediaStream });

export const pipCallScope = (phase: CallPhase = "active") =>
  fork({
    values: [
      [callModel.$callId, "call-1"],
      [callModel.$callRole, "tutor"],
      [callModel.$callPhase, phase],
      [callModel.$outgoingCallPeer, { name: "Мария Петрова", role: "student" }],
    ],
  });

export const attachPipMedia = async (scope: Scope) => {
  const local = createFakeStream();
  const remote = createFakeStream();
  await allSettled(callModel.localMediaAttached, {
    scope,
    params: {
      localStream: local as unknown as MediaStream,
      remoteStream: remote as unknown as MediaStream,
    },
  });
  return { local, remote };
};

export const openPipWindow = async (scope: Scope, opener: Window) => {
  const owner = { callId: "call-1", opener };
  await allSettled(callPictureInPictureModel.hostMounted, { scope, params: owner });
  await allSettled(callPictureInPictureLifecycleModel.openRequested, { scope, params: owner });
  const ticket = scope.getState(callPictureInPictureLifecycleModel.$openWindow)?.ticket;
  if (!ticket) throw new Error("Expected a current picture-in-picture window");
  return ticket;
};

export const endPipCall = (scope: Scope) =>
  allSettled(callModel.callTerminated, {
    scope,
    params: { address: { callId: "call-1", role: "tutor" }, signal: null },
  });

export const renderPipComponent = (scope: Scope, component: ReactNode) =>
  render(
    <EffectorProvider value={scope}>
      <ThemeProvider theme={theme}>{component}</ThemeProvider>
    </EffectorProvider>
  );
