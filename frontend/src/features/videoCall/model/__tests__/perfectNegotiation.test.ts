// @vitest-isolate: the WebRTC callbacks drive the global call model.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { callModel } from "../index";
import type { CallSignalingInbound } from "../signaling.types";
import { getSession, setWebRtcAdapter } from "../webrtc.helpers";
import {
  connectCallerSession,
  installTransport,
  receive,
  resetCallFlow,
  settleMicrotasks,
  startCalleeSession,
  startCallerSession,
} from "./callFlow";
import { createFakeAdapter, createFakeStream } from "./fakeWebrtc";
import type { FakeAdapter, FakeStream } from "./fakeWebrtc";

describe("features/videoCall perfect negotiation (glare)", () => {
  let sent: CallSignalingInbound[];

  beforeEach(() => {
    sent = installTransport();
  });

  afterEach(() => {
    resetCallFlow();
    vi.restoreAllMocks();
  });

  it("should ignore a glaring offer on the impolite side", async () => {
    setWebRtcAdapter(createFakeAdapter());

    await startCallerSession("c-impolite");

    const session = getSession("c-impolite");
    expect(session?.polite).toBe(false);
    expect(session?.pc.signalingState).toBe("have-local-offer");
    sent.length = 0;

    receive({ type: "webrtc_offer", callId: "c-impolite", sdp: { type: "offer", sdp: "glare" } });
    await settleMicrotasks();

    expect(sent.find((m) => m.type === "webrtc_answer")).toBeUndefined();
    expect(getSession("c-impolite")?.ignoreOffer).toBe(true);
  });

  it("answers a replayed offer once while createAnswer is pending and resends the cached answer afterwards", async () => {
    const adapter = createFakeAdapter();
    setWebRtcAdapter(adapter);
    const callId = "replayed-offer";
    await connectCallerSession(callId);
    const pc = adapter.peerConnections[0];
    let finishAnswer: (answer: RTCSessionDescriptionInit) => void = () => undefined;
    pc.createAnswer.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishAnswer = resolve;
        })
    );
    const offer = {
      type: "webrtc_offer" as const,
      callId,
      offerId: "same-offer",
      sdp: { type: "offer" as const, sdp: "late-camera" },
    };
    sent.length = 0;
    pc.setRemoteDescription.mockClear();
    receive(offer);
    await settleMicrotasks();
    expect(pc.createAnswer).toHaveBeenCalledTimes(1);
    expect(pc.signalingState).toBe("have-remote-offer");
    receive(offer);
    await settleMicrotasks();
    finishAnswer({ type: "answer", sdp: "accepted-camera" });
    await settleMicrotasks();
    const answer = {
      type: "webrtc_answer",
      callId,
      offerId: "same-offer",
      sdp: { type: "answer", sdp: "accepted-camera" },
    };
    expect(sent.filter(({ type }) => type === "webrtc_answer")).toEqual([answer]);
    expect(pc.setRemoteDescription).toHaveBeenCalledTimes(1);

    receive(offer);
    await settleMicrotasks();
    expect(sent.filter(({ type }) => type === "webrtc_answer")).toEqual([answer, answer]);
    expect(pc.createAnswer).toHaveBeenCalledTimes(1);
    expect(pc.setRemoteDescription).toHaveBeenCalledTimes(1);

    receive({ ...offer, offerId: "newer-offer", sdp: { type: "offer", sdp: "newer" } });
    await settleMicrotasks();
    expect(pc.setRemoteDescription).toHaveBeenCalledTimes(2);
    expect(sent.filter(({ type }) => type === "webrtc_answer")).toHaveLength(3);
    receive(offer);
    await settleMicrotasks();
    expect(pc.setRemoteDescription).toHaveBeenCalledTimes(2);
    expect(sent.filter(({ type }) => type === "webrtc_answer")).toHaveLength(3);
  });

  it("does not acquire local media again for an identical offer received during the permission prompt", async () => {
    let resolveMedia: (stream: FakeStream) => void = () => undefined;
    const adapter = createFakeAdapter({
      getUserMedia: () =>
        new Promise((resolve) => {
          resolveMedia = resolve;
        }),
    });
    setWebRtcAdapter(adapter);
    const callId = "duplicate-before-local-media";
    receive({ type: "call_incoming", callId, callerName: "Анна", lesson: null, iceServers: [] });
    callModel.acceptCall();
    const offer = {
      type: "webrtc_offer" as const,
      callId,
      offerId: "initial-offer",
      sdp: { type: "offer" as const, sdp: "initial" },
    };
    receive(offer);
    receive(offer);
    await settleMicrotasks();
    expect(adapter.getUserMedia).toHaveBeenCalledTimes(1);
    resolveMedia(createFakeStream());
    await settleMicrotasks();
    expect(adapter.peerConnections[0].setRemoteDescription).toHaveBeenCalledTimes(1);
    expect(sent.filter(({ type }) => type === "webrtc_answer")).toEqual([
      expect.objectContaining({ offerId: "initial-offer" }),
    ]);
  });

  it("should answer a glaring offer on the polite side and then resend its own offer", async () => {
    const adapter: FakeAdapter = createFakeAdapter({
      getUserMedia: async (constraints) => {
        if (constraints.video && constraints.audio) throw new Error("NotReadableError");
        if (constraints.video) return createFakeStream(["video"]);
        return createFakeStream(["audio"]);
      },
    });
    setWebRtcAdapter(adapter);

    await startCalleeSession("c-polite");

    expect(getSession("c-polite")?.polite).toBe(true);

    callModel.toggleCamera();
    await settleMicrotasks();
    expect(getSession("c-polite")?.pc.signalingState).toBe("have-local-offer");

    const pc = adapter.peerConnections[adapter.peerConnections.length - 1];
    pc.setLocalDescription.mockClear();
    sent.length = 0;

    receive({
      type: "webrtc_offer",
      callId: "c-polite",
      sdp: { type: "offer", sdp: "glare" },
      offerId: "glare-offer",
    });
    await settleMicrotasks();

    expect(pc.setLocalDescription).not.toHaveBeenCalledWith({ type: "rollback" });
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: "offer", sdp: "glare" });
    const types = sent.map((m) => m.type);
    expect(sent.find(({ type }) => type === "webrtc_answer")).toMatchObject({
      offerId: "glare-offer",
    });
    expect(types.indexOf("webrtc_offer")).toBeGreaterThan(types.indexOf("webrtc_answer"));
  });
});
