// @vitest-isolate: WebRTC callbacks use the unscoped call model and session registry.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

import { notificationsModel } from "@shared";

import { callModel, callPictureInPictureMediaModel, callResumeModel } from "../index";
import type { CallSignalingInbound } from "../signaling.types";
import { getSession, setWebRtcAdapter } from "../webrtc.helpers";
import {
  connectCallerSession,
  receive,
  receiveLegacyPeerMedia,
  installTransport,
  resetCallFlow,
  settleMicrotasks,
  startCalleeSession,
  startCallerSession,
} from "./callFlow";
import {
  createFakeAdapter,
  createFakeStream,
  createFakeTrack,
  endTrackBySystem,
  setTrackMutedBySystem,
  triggerConnectionState,
} from "./fakeWebrtc";
import type { FakeAdapter, FakeStream } from "./fakeWebrtc";
import { collectEvents, readStore } from "./storeProbe";

describe("features/videoCall/model screen share", () => {
  let sent: CallSignalingInbound[];
  let displayStream: FakeStream;
  let getDisplayMedia: Mock<() => Promise<FakeStream>>;
  let adapter: FakeAdapter;

  beforeEach(() => {
    sent = installTransport();
    displayStream = createFakeStream(["video"]);
    getDisplayMedia = vi.fn(async () => displayStream);
    adapter = createFakeAdapter({ getDisplayMedia });
    setWebRtcAdapter(adapter);
  });

  afterEach(() => {
    resetCallFlow();
    vi.restoreAllMocks();
  });

  it("should not start sharing while the own media is still being acquired", async () => {
    adapter = createFakeAdapter({
      getDisplayMedia,
      getUserMedia: () => new Promise(() => undefined),
    });
    setWebRtcAdapter(adapter);
    await startCallerSession("call-pending-media");

    callModel.toggleScreenShare();
    await settleMicrotasks();

    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(readStore(callModel.$screenStream)).toBeNull();
  });

  it("keeps the selected display waiting for the peer's first capability message", async () => {
    const callId = "initial-capability";
    await connectCallerSession(callId);
    const [, camera, display] = adapter.peerConnections[0].getTransceivers();
    const cameraTrack = getSession(callId)?.cameraTrack;
    const screenTrack = displayStream.getVideoTracks()[0];

    callModel.toggleScreenShare();
    await settleMicrotasks();
    expect(camera.sender.track).toBe(cameraTrack);
    expect(display.sender.track).toBeNull();
    expect(readStore(callModel.$screenStream)).toBeNull();
    expect(screenTrack.readyState).toBe("live");

    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    await settleMicrotasks();
    expect(camera.sender.track).toBe(cameraTrack);
    expect(display.sender.track).toBe(screenTrack);
    expect(readStore(callModel.$selfMediaState).screenSharingSeparate).toBe(true);
  });

  it.each(["button", "native stop", "hang up", "peer already sharing"])(
    "releases a captured display still waiting for the first peer state on %s",
    async (cancel) => {
      const callId = "cancel-initial-share";
      await connectCallerSession(callId);
      const [, camera, display] = adapter.peerConnections[0].getTransceivers();
      const cameraTrack = getSession(callId)?.cameraTrack;
      const screenTrack = displayStream.getVideoTracks()[0];

      callModel.toggleScreenShare();
      await settleMicrotasks();
      expect(readStore(callModel.$screenStream)).toBeNull();
      if (cancel === "button") callModel.toggleScreenShare();
      else if (cancel === "native stop") endTrackBySystem(screenTrack);
      else if (cancel === "hang up") callModel.hangUp();
      receive({
        type: "call_media_state",
        callId,
        micOn: true,
        cameraOn: true,
        cameraAvailable: true,
        screenSharing: cancel === "peer already sharing",
        screenSharingSeparate: cancel === "peer already sharing",
      });
      await settleMicrotasks();

      expect(screenTrack.readyState).toBe("ended");
      expect(readStore(callModel.$screenStream)).toBeNull();
      expect(readStore(callModel.$selfMediaState).screenSharing).toBe(false);
      expect(display.sender.track).toBeNull();
      expect(camera.sender.track).toBe(cameraTrack);
      expect(cameraTrack?.readyState).toBe(cancel === "hang up" ? "ended" : "live");
    }
  );

  it("keeps the camera sender live and reuses a dedicated sender for a capable peer", async () => {
    const callId = "separate-share";
    await connectCallerSession(callId);
    const pc = adapter.peerConnections[0];
    const camera = readStore(callModel.$localStream)?.getVideoTracks()[0];
    const capability = {
      type: "call_media_state" as const,
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    };
    receive(capability);
    for (let attempt = 0; attempt < 2; attempt++) {
      const display = createFakeStream(["video"]);
      getDisplayMedia.mockResolvedValueOnce(display);
      const beforeStart = sent.length;
      callModel.toggleScreenShare();
      await settleMicrotasks();
      const video = pc.getTransceivers().filter((t) => t.receiver.track.kind === "video");
      expect(video.map((t) => t.sender.track)).toEqual([camera, display.getVideoTracks()[0]]);
      expect(sent.slice(beforeStart)).toContainEqual({
        ...capability,
        screenSharing: true,
        screenSharingSeparate: true,
        cameraSuspended: false,
        screenSuspended: false,
      });
      if (attempt === 0)
        receive({ type: "webrtc_answer", callId, sdp: { type: "answer", sdp: "screen" } });
      await settleMicrotasks();
      const beforeStop = sent.length;
      display.getVideoTracks()[0].dispatchEnded();
      await settleMicrotasks();
      expect(video.map((t) => t.sender.track)).toEqual([camera, null]);
      expect(readStore(callModel.$selfMediaState).screenSharing).toBe(false);
      expect(sent.slice(beforeStop)).toContainEqual({ ...capability, cameraSuspended: false });
    }
    expect(sent.filter((m) => m.type === "webrtc_offer")).toHaveLength(2);
  });

  it.each([true, false])(
    "routes streamless tracks by transceiver when screen state arrives first: %s",
    async (stateFirst) => {
      const callId = "streams";
      await connectCallerSession(callId);
      const pc = adapter.peerConnections[0];
      const [, camera, display] = pc.getTransceivers();
      const cameraTrack = createFakeTrack("video");
      const displayTrack = createFakeTrack("video");
      const media = {
        type: "call_media_state" as const,
        callId,
        micOn: true,
        cameraOn: true,
        cameraAvailable: true,
        screenSharing: true,
        screenSharingSeparate: true,
      };
      pc.ontrack?.({ track: cameraTrack, streams: [], transceiver: camera });
      const addDisplay = () =>
        pc.ontrack?.({ track: displayTrack, streams: [], transceiver: display });
      if (stateFirst) receive(media);
      else addDisplay();
      expect(
        readStore(callPictureInPictureMediaModel.$peerTile).stream?.getVideoTracks() ?? []
      ).toEqual(stateFirst ? [] : [cameraTrack]);
      if (stateFirst) addDisplay();
      else receive(media);
      expect(readStore(callPictureInPictureMediaModel.$peerTile).videoTrack).toBe(displayTrack);
      expect(readStore(callPictureInPictureMediaModel.$peerCameraTile).videoTrack).toBe(
        cameraTrack
      );
      setTrackMutedBySystem(cameraTrack, true);
      expect(readStore(callPictureInPictureMediaModel.$peerTile).videoKind).toBe("screen");
      expect(readStore(callPictureInPictureMediaModel.$peerCameraTile).stream).toBeNull();
      setTrackMutedBySystem(cameraTrack, false);
      setTrackMutedBySystem(displayTrack, true);
      expect(readStore(callPictureInPictureMediaModel.$peerCameraTile).videoKind).toBe("camera");
      expect(readStore(callPictureInPictureMediaModel.$peerTile).stream).toBeNull();
      receive({ ...media, screenSharing: false, screenSharingSeparate: false });
      expect(readStore(callPictureInPictureMediaModel.$peerTile).videoTrack).toBe(cameraTrack);
    }
  );

  it("moves an active display to the negotiated MID and retires the unassociated slot after glare", async () => {
    const callId = "display-glare";
    await startCalleeSession(callId);
    callModel.callConnected();
    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    callModel.toggleScreenShare();
    await settleMicrotasks();
    const pc = adapter.peerConnections[0];
    const [, camera, orphan] = pc.getTransceivers();
    expect(orphan.sender.track).toBe(displayStream.getVideoTracks()[0]);
    const negotiatedDisplay = pc.addTransceiver("video", { direction: "recvonly" });
    camera.mid = "camera";
    negotiatedDisplay.mid = "display";
    // The local reservation survives rollback without a MID. The remote SDP has
    // created another screen slot, as observed in the real Chromium glare probe.
    receive({
      type: "webrtc_offer",
      callId,
      offerId: "colliding",
      sdp: {
        type: "offer",
        sdp: "v=0\r\nm=video 9 RTP/AVP 96\r\na=mid:camera\r\nm=video 9 RTP/AVP 96\r\na=mid:display\r\n",
      },
    });
    await settleMicrotasks();
    expect(orphan.stop).toHaveBeenCalledTimes(1);
    expect(negotiatedDisplay.sender.track).toBe(displayStream.getVideoTracks()[0]);
    expect(getSession(callId)?.screenTransceiver).toBe(negotiatedDisplay);
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);
    callModel.toggleScreenShare();
    await settleMicrotasks();
    expect(negotiatedDisplay.sender.track).toBeNull();
    expect(
      pc
        .getTransceivers()
        .filter((slot) => slot.receiver.track.kind === "video" && slot.direction !== "stopped")
    ).toHaveLength(2);
  });

  it("keeps the active display and disabled camera on their own senders across peer reload", async () => {
    const callId = "reload-share";
    await connectCallerSession(callId);
    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    callModel.toggleCamera();
    callModel.toggleScreenShare();
    await settleMicrotasks();
    const old = adapter.peerConnections[0];
    const stale = old.ontrack;
    sent.length = 0;
    callResumeModel.peerResumed({ callId, sessionRestart: true });
    await settleMicrotasks();
    expect(sent).toContainEqual({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: false,
      cameraAvailable: true,
      screenSharing: true,
      screenSharingSeparate: true,
      cameraSuspended: false,
      screenSuspended: false,
    });
    const [, camera, display] = adapter.peerConnections[1].getTransceivers();
    expect(camera.sender.track?.enabled).toBe(false);
    expect(display.sender.track).toBe(displayStream.getVideoTracks()[0]);
    expect(display.sender.track?.readyState).toBe("live");
    stale?.({
      track: createFakeTrack("video"),
      streams: [],
      transceiver: old.getTransceivers()[2],
    });
    expect(readStore(callModel.$remoteScreenStream)).toBeNull();
    callModel.toggleScreenShare();
    await settleMicrotasks();
    expect(display.sender.track).toBeNull();
    expect(camera.sender.track?.enabled).toBe(false);
  });

  it.each([true, false])(
    "resends a pending screen offer after signaling returns (caller: %s)",
    async (caller) => {
      const callId = "resend-display";
      if (caller) await connectCallerSession(callId);
      else {
        await startCalleeSession(callId);
        callModel.callConnected();
      }
      const pc = adapter.peerConnections[0];
      triggerConnectionState(pc, "connected");
      receive({
        type: "call_media_state",
        callId,
        micOn: true,
        cameraOn: true,
        cameraAvailable: true,
        screenSharing: false,
        screenSharingSeparate: false,
      });
      sent.length = 0;
      callModel.toggleScreenShare();
      await settleMicrotasks();
      const offer = sent.find((message) => message.type === "webrtc_offer");
      expect(offer).toBeDefined();
      expect(pc.signalingState).toBe("have-local-offer");
      sent.length = 0;
      callResumeModel.peerResumed({ callId, sessionRestart: false });
      await settleMicrotasks();
      expect(sent).toContainEqual(offer);
      expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);
      expect(pc.restartIce).not.toHaveBeenCalled();
    }
  );

  it("resends the polite side's pending screen offer when media recovers after signaling", async () => {
    const callId = "display-reconnect";
    await startCalleeSession(callId);
    callModel.callConnected();
    const pc = adapter.peerConnections[0];
    triggerConnectionState(pc, "connected");
    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    sent.length = 0;
    callModel.toggleScreenShare();
    await settleMicrotasks();
    const pending = sent.find((message) => message.type === "webrtc_offer");
    expect(pending).toBeDefined();
    expect(pc.signalingState).toBe("have-local-offer");
    triggerConnectionState(pc, "disconnected");
    sent.length = 0;
    callResumeModel.peerResumed({ callId, sessionRestart: false });
    await settleMicrotasks();
    expect(sent.filter((message) => message.type === "webrtc_offer")).toHaveLength(0);
    triggerConnectionState(pc, "connected");
    await settleMicrotasks();
    expect(sent.filter((message) => message.type === "webrtc_offer")).toEqual([pending]);
    expect(pc.restartIce).not.toHaveBeenCalled();
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);
  });

  it("offers the active display again when answering a colliding offer fails", async () => {
    const callId = "failed-glare";
    await startCalleeSession(callId);
    callModel.callConnected();
    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    callModel.toggleScreenShare();
    await settleMicrotasks();
    const pc = adapter.peerConnections[0];
    const firstOffer = sent.find((message) => message.type === "webrtc_offer");
    expect(firstOffer).toBeDefined();
    pc.createAnswer.mockRejectedValueOnce(new Error("bad colliding offer"));
    sent.length = 0;
    receive({ type: "webrtc_offer", callId, sdp: { type: "offer", sdp: "colliding" } });
    await settleMicrotasks();
    const retry = sent.find((message) => message.type === "webrtc_offer");
    expect(retry).toBeDefined();
    expect(retry).not.toEqual(firstOffer);
    expect(pc.setLocalDescription).toHaveBeenCalledWith({ type: "rollback" });
    expect(getSession(callId)?.lastOffer?.startingScreen).toBe(readStore(callModel.$screenStream));
    expect(displayStream.getVideoTracks()[0].readyState).toBe("live");
    receive({ type: "webrtc_answer", callId, sdp: { type: "answer", sdp: "display" } });
    await settleMicrotasks();
    expect(pc.signalingState).toBe("stable");
    expect(pc.getTransceivers()[2].currentDirection).toBe("sendrecv");
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);
    expect(readStore(callModel.$callPhase)).toBe("active");
  });

  it("restores the original camera and display reservations when rollback removes adopted incoming slots", async () => {
    const callId = "failed-glare-after-rebuild";
    await startCalleeSession(callId);
    callModel.callConnected();
    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    callModel.toggleScreenShare();
    await settleMicrotasks();
    receive({ type: "webrtc_answer", callId, sdp: { type: "answer", sdp: "screen" } });
    await settleMicrotasks();
    callResumeModel.peerResumed({ callId, sessionRestart: true });
    await settleMicrotasks();

    const pc = adapter.peerConnections[1];
    const [, originalCamera, originalDisplay] = pc.getTransceivers();
    const acceptedCamera = pc.addTransceiver("video", { direction: "recvonly" });
    const acceptedDisplay = pc.addTransceiver("video", { direction: "recvonly" });
    acceptedCamera.mid = "camera";
    acceptedDisplay.mid = "display";
    pc.createAnswer.mockRejectedValueOnce(new Error("could not create answer"));
    const setDescription = pc.setLocalDescription.getMockImplementation();
    if (!setDescription) throw new Error("Missing fake local-description implementation");
    pc.setLocalDescription.mockImplementationOnce(async (description) => {
      await setDescription(description);
      // JSEP removes the remote-offer-created slots and keeps the local reservations.
      pc.localDescription = null;
      pc.remoteDescription = null;
      for (const slot of [acceptedCamera, acceptedDisplay]) {
        slot.stop();
        pc.getTransceivers().splice(pc.getTransceivers().indexOf(slot), 1);
        pc.getSenders().splice(pc.getSenders().indexOf(slot.sender), 1);
      }
    });
    sent.length = 0;
    receive({
      type: "webrtc_offer",
      callId,
      offerId: "glare-on-rebuilt-pc",
      sdp: {
        type: "offer",
        sdp: "v=0\r\nm=video 9 RTP/AVP 96\r\na=mid:camera\r\nm=video 9 RTP/AVP 96\r\na=mid:display\r\n",
      },
    });
    await settleMicrotasks();
    const session = getSession(callId);
    expect(pc.setLocalDescription).toHaveBeenCalledWith({ type: "rollback" });
    expect(originalCamera.stop).not.toHaveBeenCalled();
    expect(originalDisplay.stop).not.toHaveBeenCalled();
    expect(session?.videoTransceiver).toBe(originalCamera);
    expect(session?.screenTransceiver).toBe(originalDisplay);
    expect(originalCamera.sender.track).toBe(session?.cameraTrack);
    expect(originalDisplay.sender.track).toBe(displayStream.getVideoTracks()[0]);
    expect(sent.filter(({ type }) => type === "webrtc_offer")).toHaveLength(1);
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);
    expect(displayStream.getVideoTracks()[0].stop).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "resolves simultaneous screen shares consistently (caller: %s)",
    async (caller) => {
      const callId = "simultaneous-display";
      if (caller) await connectCallerSession(callId);
      else {
        await startCalleeSession(callId);
        callModel.callConnected();
      }
      receive({
        type: "call_media_state",
        callId,
        micOn: true,
        cameraOn: true,
        cameraAvailable: true,
        screenSharing: false,
        screenSharingSeparate: false,
      });
      callModel.toggleScreenShare();
      await settleMicrotasks();
      receive({
        type: "call_media_state",
        callId,
        micOn: true,
        cameraOn: true,
        cameraAvailable: true,
        screenSharing: true,
        screenSharingSeparate: true,
      });
      await settleMicrotasks();
      expect(readStore(callModel.$selfMediaState).screenSharing).toBe(caller);
      expect(displayStream.getVideoTracks()[0].readyState).toBe(caller ? "live" : "ended");
      expect(displayStream.getVideoTracks()[0].stop).toHaveBeenCalledTimes(caller ? 0 : 1);
      expect(readStore(callModel.$screenShareError)).toBe(
        caller ? null : "Собеседник уже демонстрирует экран"
      );
    }
  );

  it("releases a display when its first answer fails and leaves the camera and call intact", async () => {
    const callId = "failed-answer";
    await connectCallerSession(callId);
    receive({
      type: "call_media_state",
      callId,
      micOn: true,
      cameraOn: true,
      cameraAvailable: true,
      screenSharing: false,
      screenSharingSeparate: false,
    });
    callModel.toggleScreenShare();
    await settleMicrotasks();
    const pc = adapter.peerConnections[0];
    const [, camera, display] = pc.getTransceivers();
    expect(display.sender.track).toBe(displayStream.getVideoTracks()[0]);
    pc.setRemoteDescription.mockRejectedValueOnce(new Error("bad answer"));
    receive({ type: "webrtc_answer", callId, sdp: { type: "answer", sdp: "invalid" } });
    await settleMicrotasks();
    expect(displayStream.getVideoTracks()[0].stop).toHaveBeenCalled();
    expect(display.sender.track).toBeNull();
    expect(camera.sender.track?.readyState).toBe("live");
    expect(readStore(callModel.$screenStream)).toBeNull();
    expect(readStore(callModel.$callPhase)).toBe("active");
    expect(readStore(callPictureInPictureMediaModel.$bannerText)).toContain(
      "Не удалось начать демонстрацию экрана"
    );
  });

  it("should start sharing and broadcast screenSharing:true", async () => {
    await startCallerSession("call-1");
    receiveLegacyPeerMedia("call-1");
    sent.length = 0;

    callModel.toggleScreenShare();
    await settleMicrotasks();

    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);
    expect(sent.find((m) => m.type === "call_media_state")).toMatchObject({
      screenSharing: true,
      cameraAvailable: true,
    });
  });

  it("should revert to camera when the native Stop (ended) fires", async () => {
    await startCallerSession("call-2");
    receiveLegacyPeerMedia("call-2");
    callModel.toggleScreenShare();
    await settleMicrotasks();
    sent.length = 0;

    displayStream.getVideoTracks()[0].dispatchEnded();
    await settleMicrotasks();

    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(false);
    expect(sent.find((m) => m.type === "call_media_state")).toMatchObject({
      screenSharing: false,
      cameraAvailable: true,
    });
  });

  it("should block sharing with an info toast when the peer is already sharing", async () => {
    await startCallerSession("call-3");
    callModel.peerMediaStateChanged({
      micOn: true,
      cameraOn: true,
      screenSharing: true,
      cameraAvailable: true,
    });
    sent.length = 0;
    getDisplayMedia.mockClear();
    const toasts = collectEvents(notificationsModel.showInfoEvent);

    callModel.toggleScreenShare();
    await settleMicrotasks();
    toasts.unwatch();

    expect(toasts.calls).toContain("Собеседник уже демонстрирует экран");
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(false);
    expect(sent.find((m) => m.type === "call_media_state")).toBeUndefined();
  });

  it("should stop the screen share when the call ends", async () => {
    await startCallerSession("call-4");
    receiveLegacyPeerMedia("call-4");
    callModel.toggleScreenShare();
    await settleMicrotasks();
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(true);

    callModel.hangUp();
    await settleMicrotasks();

    const screenTrack = displayStream.getVideoTracks()[0];
    expect(screenTrack.stop).toHaveBeenCalled();
  });

  it("should show an error toast when the screen share cannot start", async () => {
    getDisplayMedia.mockRejectedValueOnce(new DOMException("busy", "NotReadableError"));
    await startCallerSession("call-5");
    const errors = collectEvents(notificationsModel.showErrorEvent);

    callModel.toggleScreenShare();
    await settleMicrotasks();
    errors.unwatch();

    expect(errors.calls).toContain("Не удалось начать демонстрацию экрана");
    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(false);
  });

  it("should stay silent when the user closes the screen picker", async () => {
    getDisplayMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await startCallerSession("call-6");
    const errors = collectEvents(notificationsModel.showErrorEvent);

    callModel.toggleScreenShare();
    await settleMicrotasks();
    errors.unwatch();

    expect(errors.calls).toHaveLength(0);
  });

  it("should report screenSharing:false and warn when restoring the camera track fails", async () => {
    await startCallerSession("call-7");
    receiveLegacyPeerMedia("call-7");
    callModel.toggleScreenShare();
    await settleMicrotasks();
    const [videoTransceiver] = adapter.peerConnections[0]
      .getTransceivers()
      .filter((transceiver) => transceiver.receiver.track.kind === "video");
    videoTransceiver.sender.replaceTrack.mockRejectedValueOnce(new Error("replace failed"));
    sent.length = 0;
    const errors = collectEvents(notificationsModel.showErrorEvent);

    callModel.toggleScreenShare();
    await settleMicrotasks();
    errors.unwatch();

    expect(readStore(callModel.$selfMediaState).screenSharing).toBe(false);
    expect(readStore(callModel.$screenStream)).toBeNull();
    expect(sent.find((m) => m.type === "call_media_state")).toMatchObject({
      screenSharing: false,
    });
    expect(errors.calls).toContain("Не удалось вернуть камеру после демонстрации экрана");
  });

  it("should preview the shared screen in the own tile while sharing", async () => {
    await startCallerSession("call-8");
    receiveLegacyPeerMedia("call-8");
    const camera = readStore(callModel.$localTileStream);

    callModel.toggleScreenShare();
    await settleMicrotasks();
    expect(readStore(callModel.$localTileStream)).toBe(displayStream);

    callModel.toggleScreenShare();
    await settleMicrotasks();
    expect(readStore(callModel.$localTileStream)).toBe(camera);
  });
});
