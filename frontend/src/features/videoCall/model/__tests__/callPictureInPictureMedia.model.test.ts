// @vitest-isolate: exercises unscoped WebRTC sessions and the transport registry.
import { allSettled, createWatch, fork } from "effector";
import type { Scope } from "effector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notificationsModel } from "@shared";

import {
  CONNECTING_TEXT,
  PEER_AUDIO_UNAVAILABLE_TEXT,
  RECONNECTING_TEXT,
  STUDENT_MIC_SUSPENDED_TEXT,
  STUDENT_MINIMIZED_TEXT,
} from "../../videoCall.constants";
import {
  CAMERA_BUSY_TEXT,
  CAMERA_FAILED_TEXT,
  DEFAULT_SELF_MEDIA_STATE,
  MIC_BUSY_TEXT,
  MIC_FAILED_TEXT,
} from "../call.constants";
import * as callModel from "../call.model";
import * as pipModel from "../callPictureInPicture.model";
import * as pipLifecycleModel from "../callPictureInPictureLifecycle.model";
import * as pipMediaModel from "../callPictureInPictureMedia.model";
import * as callPresenceModel from "../callPresence.model";
import * as callStageModel from "../callStage.model";
import "../index";
import * as peerSessionModel from "../peerSession.model";
import * as peerViewModel from "../peerView.model";
import type { CallRole } from "../signaling.types";
import { getSession, setWebRtcAdapter } from "../webrtc.helpers";
import {
  connectCallerSession,
  installTransport,
  receive,
  resetCallFlow,
  settleMicrotasks,
} from "./callFlow";
import {
  createPictureInPictureWindow,
  installDocumentPictureInPicture,
} from "./fakePictureInPicture";
import {
  createFakeAdapter,
  createFakeStream,
  createFakeTrack,
  endTrackBySystem,
  setTrackMutedBySystem,
} from "./fakeWebrtc";
import type { FakeStream, FakeTrack } from "./fakeWebrtc";
import { readStore } from "./storeProbe";

const asStream = (stream: FakeStream) => stream as unknown as MediaStream;
const asTrack = (track: FakeTrack) => track as unknown as MediaStreamTrack;

const callScope = (role: CallRole = "tutor") =>
  fork({
    values: [
      [callModel.$callPhase, "connecting"],
      [callModel.$callRole, role],
      [callModel.$callId, "call"],
      [callModel.$outgoingCallPeer, { name: "Собеседник", role }],
      [callPresenceModel.$backgroundCapability, { audio: true, video: true }],
      [callPresenceModel.$isVisible, true],
    ],
  });

const attachStreams = (scope: Scope, local: FakeStream, remote: FakeStream) =>
  allSettled(callModel.localMediaAttached, {
    scope,
    params: { localStream: asStream(local), remoteStream: asStream(remote) },
  });

const terminate = (scope: Scope, role: CallRole = "tutor") =>
  allSettled(callModel.callTerminated, {
    scope,
    params: { address: { callId: "call", role }, signal: null },
  });

beforeEach(() => {
  setWebRtcAdapter(createFakeAdapter());
  installTransport();
});
afterEach(() => {
  resetCallFlow();
  notificationsModel.hideNotification();
  vi.restoreAllMocks();
});

describe("features/videoCall/model PiP media projection", () => {
  it("selects the same incoming display in both views during simultaneous sharing", async () => {
    const scope = callScope();
    const media = { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: true, screenSharingSeparate: true };
    await allSettled(callModel.selfMediaStateChanged, { scope, params: media });
    await allSettled(callModel.peerMediaStateChanged, { scope, params: media });
    expect(scope.getState(pipMediaModel.$shareSide)).toBe("peer");
    expect(scope.getState(callStageModel.$presentation)).toMatchObject({
      incoming: true,
      outgoing: false,
      compactPip: true,
    });
    await terminate(scope);
  });

  it("shows connecting tiles and picks up late tracks added programmatically to the same stream", async () => {
    const scope = callScope();
    const local = createFakeStream();
    const remote = createFakeStream([]);
    await attachStreams(scope, local, remote);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      name: "Собеседник",
      videoStatus: CONNECTING_TEXT,
      stream: null,
    });
    expect(scope.getState(pipMediaModel.$selfTile)).toMatchObject({
      name: "Вы",
      videoKind: "camera",
      cameraActive: true,
      audioActive: true,
      mirrorCamera: true,
    });

    const video = createFakeTrack("video");
    remote.addTrack(video);
    await allSettled(peerSessionModel.remoteTrackAdded, { scope, params: asTrack(video) });
    const liveStream = scope.getState(pipMediaModel.$peerTile).stream;
    expect(liveStream?.getTracks()).toEqual([video]);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      videoStatus: null,
      videoTrack: video,
      mirrorCamera: false,
      videoKind: "camera",
    });

    const audio = createFakeTrack("audio");
    remote.addTrack(audio);
    await allSettled(peerSessionModel.remoteTrackAdded, { scope, params: asTrack(audio) });
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      stream: liveStream,
      audioActive: true,
      audioStatus: null,
    });
    const next = createFakeTrack("video");
    remote.addTrack(next);
    await allSettled(peerSessionModel.remoteTrackAdded, { scope, params: asTrack(next) });
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getTracks()).toEqual([next]);
    expect(scope.getState(pipMediaModel.$peerTile).stream).not.toBe(liveStream);
    await terminate(scope);
  });

  it("keeps initially muted receiver tracks connecting until media first flows", async () => {
    const scope = callScope();
    const remote = createFakeStream();
    const camera = remote.getVideoTracks()[0];
    const mic = remote.getAudioTracks()[0];
    camera.muted = true;
    mic.muted = true;
    await attachStreams(scope, createFakeStream(), remote);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      videoStatus: CONNECTING_TEXT,
      audioStatus: CONNECTING_TEXT,
      stream: null,
      audioActive: false,
    });
    expect(scope.getState(peerViewModel.$peerInterruption)).toBeNull();
    expect(scope.getState(peerViewModel.$peerAudioNotice)).toBeNull();
    setTrackMutedBySystem(camera, false);
    setTrackMutedBySystem(mic, false);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      videoStatus: null,
      audioStatus: null,
      audioActive: true,
    });
    setTrackMutedBySystem(camera, true);
    setTrackMutedBySystem(mic, true);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      videoStatus: RECONNECTING_TEXT,
      audioStatus: PEER_AUDIO_UNAVAILABLE_TEXT,
    });
    expect(scope.getState(peerViewModel.$peerInterruption)?.label).toBe(RECONNECTING_TEXT);
    expect(scope.getState(peerViewModel.$peerAudioNotice)).toBe(PEER_AUDIO_UNAVAILABLE_TEXT);
    await terminate(scope);
  });

  it("updates only the call scope on muted, unmuted, ended and removed tracks, cleaning listeners on replacement and termination", async () => {
    const scope = callScope();
    const otherScope = callScope();
    const local = createFakeStream();
    const remote = createFakeStream();
    const camera = remote.getVideoTracks()[0];
    const mic = remote.getAudioTracks()[0];
    const removeCameraListener = vi.spyOn(camera, "removeEventListener");
    const removeStreamListener = vi.spyOn(remote, "removeEventListener");
    await attachStreams(scope, local, remote);
    await attachStreams(otherScope, createFakeStream(), createFakeStream());

    setTrackMutedBySystem(camera, true);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      media: { cameraOn: true },
      videoStatus: RECONNECTING_TEXT,
      stream: null,
    });
    expect(otherScope.getState(pipMediaModel.$peerTile).videoKind).toBe("camera");
    setTrackMutedBySystem(camera, false);
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getTracks()).toEqual([camera]);
    setTrackMutedBySystem(mic, true);
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      media: { micOn: true },
      audioActive: false,
      audioStatus: PEER_AUDIO_UNAVAILABLE_TEXT,
    });
    expect(scope.getState(peerViewModel.$peerAudioNotice)).toBe(PEER_AUDIO_UNAVAILABLE_TEXT);
    setTrackMutedBySystem(mic, false);
    expect(scope.getState(peerViewModel.$peerAudioNotice)).toBeNull();
    endTrackBySystem(camera);
    expect(scope.getState(pipMediaModel.$peerTile).stream).toBeNull();

    remote.removeTrack(camera);
    remote.dispatch("removetrack");
    expect(scope.getState(pipMediaModel.$peerTile).videoTrack).toBeNull();
    expect(removeCameraListener).toHaveBeenCalledWith("mute", expect.any(Function));
    const freshRemote = createFakeStream();
    const fresh = freshRemote.getVideoTracks()[0];
    const removeFreshListener = vi.spyOn(fresh, "removeEventListener");
    await allSettled(peerSessionModel.remoteStreamReplaced, {
      scope,
      params: asStream(freshRemote),
    });
    expect(removeStreamListener).toHaveBeenCalledWith("removetrack", expect.any(Function));
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getTracks()).toEqual([fresh]);

    const values: unknown[] = [];
    const unwatch = createWatch({
      unit: pipMediaModel.$peerTile,
      scope,
      fn: (tile) => values.push(tile),
    });
    setTrackMutedBySystem(camera, false);
    remote.dispatch("addtrack");
    expect(values).toEqual([]);
    await terminate(scope);
    expect(removeFreshListener).toHaveBeenCalledWith("ended", expect.any(Function));
    expect(scope.getState(pipMediaModel.$peerTile).videoTrack).toBeNull();
    const updateCount = values.length;
    setTrackMutedBySystem(fresh, true);
    expect(values).toHaveLength(updateCount);
    expect(fresh.stop).not.toHaveBeenCalled();
    unwatch();
    await terminate(otherScope);
  });

  it.each(["tutor", "student"] as const)(
    "preserves the role-specific background status when only the separate camera is paused: %s",
    async (role) => {
      const scope = callScope(role);
      const remote = createFakeStream();
      const display = createFakeStream(["video"]);
      await attachStreams(scope, createFakeStream(), remote);
      await allSettled(callModel.$remoteScreenStream, { scope, params: asStream(display) });
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: true, screenSharingSeparate: true },
      });
      await allSettled(callPresenceModel.peerPresenceReceived, {
        scope,
        params: { presence: "background", videoSuspended: false, audioSuspended: false },
      });
      setTrackMutedBySystem(remote.getVideoTracks()[0], true);
      expect(scope.getState(pipMediaModel.$peerCameraTile)).toMatchObject({
        stream: null,
        videoStatus: role === "tutor" ? STUDENT_MINIMIZED_TEXT : RECONNECTING_TEXT,
      });
      expect(scope.getState(pipMediaModel.$peerTile).videoTrack).toBe(display.getVideoTracks()[0]);
      setTrackMutedBySystem(remote.getVideoTracks()[0], false);
      setTrackMutedBySystem(display.getVideoTracks()[0], true);
      expect(scope.getState(pipMediaModel.$peerCameraTile).videoTrack).toBe(
        remote.getVideoTracks()[0]
      );
      expect(scope.getState(pipMediaModel.$peerCameraTile).stream).not.toBeNull();
      await terminate(scope, role);
    }
  );

  it("uses independently reported source suspension even while the receiver's tracks remain live", async () => {
    const scope = callScope();
    const remote = createFakeStream();
    const display = createFakeStream(["video"]);
    await attachStreams(scope, createFakeStream(), remote);
    await allSettled(callModel.$remoteScreenStream, { scope, params: asStream(display) });
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, cameraSuspended: true },
    });
    await allSettled(callPresenceModel.peerPresenceReceived, {
      scope,
      params: { presence: "on_screen", audioSuspended: false, videoSuspended: true },
    });
    expect(scope.getState(pipMediaModel.$peerCameraTile).stream).toBeNull();
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: {
        ...DEFAULT_SELF_MEDIA_STATE,
        screenSharing: true,
        screenSharingSeparate: true,
        cameraSuspended: true,
        screenSuspended: false,
      },
    });
    // Legacy presence still describes the suspended camera, but the display is live.
    expect(scope.getState(pipMediaModel.$peerCameraTile).stream).toBeNull();
    expect(scope.getState(pipMediaModel.$peerTile).videoTrack).toBe(display.getVideoTracks()[0]);
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: {
        ...DEFAULT_SELF_MEDIA_STATE,
        screenSharing: true,
        screenSharingSeparate: true,
        cameraSuspended: false,
        screenSuspended: true,
      },
    });
    expect(scope.getState(pipMediaModel.$peerCameraTile).stream).not.toBeNull();
    expect(scope.getState(pipMediaModel.$peerTile).stream).toBeNull();
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharingSeparate: false, cameraSuspended: false },
    });
    // The corresponding presence with videoSuspended:false has not yet arrived.
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getVideoTracks()).toEqual(
      remote.getVideoTracks()
    );
    expect(scope.getState(pipMediaModel.$nativePeerTile).stream).not.toBeNull();
    await terminate(scope);
  });

  it("uses a fresh primary presence report when separate display suspension is omitted", async () => {
    const scope = callScope();
    const remote = createFakeStream();
    const display = createFakeStream(["video"]);
    await attachStreams(scope, createFakeStream(), remote);
    await allSettled(callModel.$remoteScreenStream, { scope, params: asStream(display) });
    const suspended = {
      presence: "on_screen" as const,
      audioSuspended: false,
      videoSuspended: true,
    };
    await allSettled(callPresenceModel.peerPresenceReceived, { scope, params: suspended });
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: true, screenSharingSeparate: true },
    });
    // The previous primary source was the camera; its report does not apply to the new display.
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getVideoTracks()).toEqual(
      display.getVideoTracks()
    );
    await allSettled(callPresenceModel.peerPresenceReceived, { scope, params: suspended });
    // The same flag is now a fresh report about the display even though the receiver still has live tracks.
    expect(scope.getState(pipMediaModel.$peerTile).stream).toBeNull();
    expect(scope.getState(pipMediaModel.$peerCameraTile).stream?.getVideoTracks()).toEqual(
      remote.getVideoTracks()
    );
    await allSettled(callPresenceModel.peerPresenceReceived, {
      scope,
      params: { ...suspended, videoSuspended: false },
    });
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getVideoTracks()).toEqual(
      display.getVideoTracks()
    );
    await allSettled(callPresenceModel.peerPresenceReceived, { scope, params: suspended });
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharingSeparate: false },
    });
    expect(scope.getState(pipMediaModel.$peerTile).stream?.getVideoTracks()).toEqual(
      remote.getVideoTracks()
    );
    await allSettled(callPresenceModel.peerPresenceReceived, { scope, params: suspended });
    expect(scope.getState(pipMediaModel.$peerTile).stream).toBeNull();
    await terminate(scope);
  });

  it.each(["tutor", "student"] as const)(
    "shows learner-safe role-specific interruption labels for a %s",
    async (role) => {
      const scope = callScope(role);
      await attachStreams(scope, createFakeStream(), createFakeStream());
      await allSettled(callPresenceModel.peerPresenceReceived, {
        scope,
        params: { presence: "background", videoSuspended: true, audioSuspended: true },
      });
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        stream: null,
        media: { cameraOn: true, micOn: true },
        videoStatus: role === "tutor" ? STUDENT_MINIMIZED_TEXT : RECONNECTING_TEXT,
        audioStatus: role === "tutor" ? STUDENT_MIC_SUSPENDED_TEXT : PEER_AUDIO_UNAVAILABLE_TEXT,
        audioActive: false,
      });
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, micOn: false },
      });
      const notice = role === "tutor" ? STUDENT_MIC_SUSPENDED_TEXT : PEER_AUDIO_UNAVAILABLE_TEXT;
      expect(scope.getState(peerViewModel.$peerAudioNotice)).toBe(notice);
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        media: { micOn: false },
        audioActive: false,
        audioStatus: notice,
      });
      await allSettled(callPresenceModel.peerPresenceReceived, {
        scope,
        params: { presence: "background", videoSuspended: false, audioSuspended: false },
      });
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        media: { micOn: false },
        audioActive: false,
        audioStatus: null,
      });
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: DEFAULT_SELF_MEDIA_STATE,
      });
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        videoKind: "camera",
        videoStatus: null,
        audioStatus: null,
        audioActive: true,
      });
      await terminate(scope, role);
    }
  );

  it.each(["tutor", "student"] as const)(
    "keeps the peer's still transmitting audio active during a signaling disconnection for a %s",
    async (role) => {
      const scope = callScope(role);
      const remote = createFakeStream();
      await attachStreams(scope, createFakeStream(), remote);
      await allSettled(callPresenceModel.peerPresenceReceived, {
        scope,
        params: { presence: "disconnected", videoSuspended: false, audioSuspended: false },
      });
      expect(scope.getState(peerViewModel.$peerInterruption)?.label).toBe(RECONNECTING_TEXT);
      expect(scope.getState(peerViewModel.$peerAudioNotice)).toBeNull();
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        audioStatus: null,
        audioActive: true,
      });
      setTrackMutedBySystem(remote.getAudioTracks()[0], true);
      expect(scope.getState(peerViewModel.$peerAudioNotice)).toBe(PEER_AUDIO_UNAVAILABLE_TEXT);
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        audioStatus: PEER_AUDIO_UNAVAILABLE_TEXT,
        audioActive: false,
      });
      setTrackMutedBySystem(remote.getAudioTracks()[0], false);
      expect(scope.getState(peerViewModel.$peerAudioNotice)).toBeNull();
      expect(scope.getState(pipMediaModel.$peerTile).audioActive).toBe(true);
      await terminate(scope, role);
    }
  );

  it.each(["tutor", "student"] as const)(
    "shows reported on-screen media suspension for a %s even while receiving live tracks",
    async (role) => {
      const scope = callScope(role);
      const remote = createFakeStream();
      await attachStreams(scope, createFakeStream(), remote);
      await allSettled(callPresenceModel.peerPresenceReceived, {
        scope,
        params: { presence: "on_screen", videoSuspended: true, audioSuspended: true },
      });
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        media: { cameraOn: true, micOn: true },
        stream: null,
        videoStatus: RECONNECTING_TEXT,
        audioStatus: PEER_AUDIO_UNAVAILABLE_TEXT,
        cameraActive: false,
        audioActive: false,
      });
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: { ...DEFAULT_SELF_MEDIA_STATE, cameraOn: false, micOn: false },
      });
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        stream: null,
        videoStatus: null,
        audioStatus: null,
      });
      await allSettled(callPresenceModel.peerPresenceReceived, {
        scope,
        params: { presence: "on_screen", videoSuspended: false, audioSuspended: false },
      });
      await allSettled(callModel.peerMediaStateChanged, {
        scope,
        params: DEFAULT_SELF_MEDIA_STATE,
      });
      expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
        videoTrack: remote.getVideoTracks()[0],
        videoStatus: null,
        audioStatus: null,
        cameraActive: true,
        audioActive: true,
      });
      await terminate(scope, role);
    }
  );

  it("projects the active screen track separately from a muted own camera and restores the camera orientation after sharing", async () => {
    const scope = callScope();
    const local = createFakeStream();
    const screen = createFakeStream(["video"]);
    const camera = local.getVideoTracks()[0];
    const rear = createFakeTrack("video");
    vi.spyOn(rear, "getSettings").mockReturnValue({ facingMode: "environment" });
    const screenTrack = screen.getVideoTracks()[0];
    await attachStreams(scope, local, createFakeStream());
    const peerStream = scope.getState(pipMediaModel.$peerTile).stream;
    const peerUpdates: Array<MediaStream | null> = [];
    const unwatch = createWatch({
      unit: pipMediaModel.$peerTile,
      scope,
      fn: (tile) => peerUpdates.push(tile.stream),
    });
    await allSettled(callModel.screenStreamChanged, { scope, params: asStream(screen) });
    await allSettled(callModel.selfMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, screenSharing: true },
    });
    setTrackMutedBySystem(camera, true);
    expect(scope.getState(pipMediaModel.$selfTile)).toMatchObject({
      videoTrack: screenTrack,
      videoKind: "screen",
      mirrorCamera: false,
      cameraActive: false,
      videoStatus: null,
      media: { cameraOn: true },
    });
    expect(scope.getState(pipMediaModel.$shareSide)).toBe("self");
    expect(scope.getState(pipMediaModel.$selfTile).stream?.getTracks()).toEqual([screenTrack]);
    setTrackMutedBySystem(screenTrack, true);
    expect(scope.getState(pipMediaModel.$selfTile)).toMatchObject({
      stream: null,
      videoKind: "placeholder",
      videoStatus: "Демонстрация экрана временно недоступна",
    });
    expect(scope.getState(pipMediaModel.$shareSide)).toBe("self");
    local.removeTrack(camera);
    local.addTrack(rear);
    await allSettled(callPresenceModel.localTracksChanged, { scope, params: asStream(local) });
    expect(scope.getState(pipMediaModel.$selfTile).cameraActive).toBe(true);
    await allSettled(callModel.screenStreamChanged, { scope, params: null });
    await allSettled(callModel.selfMediaStateChanged, { scope, params: DEFAULT_SELF_MEDIA_STATE });
    expect(scope.getState(pipMediaModel.$selfTile)).toMatchObject({
      videoTrack: rear,
      videoKind: "camera",
      mirrorCamera: false,
      cameraActive: true,
    });
    expect(scope.getState(pipMediaModel.$shareSide)).toBeNull();
    expect(peerUpdates.every((stream) => stream === peerStream)).toBe(true);
    unwatch();
    await terminate(scope);
  });

  it("keeps the peer's selected camera off while showing its live shared screen", async () => {
    const scope = callScope();
    const remote = createFakeStream();
    await attachStreams(scope, createFakeStream(), remote);
    const stream = scope.getState(pipMediaModel.$peerTile).stream;
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, cameraOn: false, screenSharing: true },
    });
    expect(scope.getState(pipMediaModel.$shareSide)).toBe("peer");
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      stream,
      videoKind: "screen",
      mirrorCamera: false,
      cameraActive: false,
      media: { cameraOn: false, screenSharing: true },
    });
    await allSettled(callModel.peerMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, cameraOn: false },
    });
    expect(scope.getState(pipMediaModel.$shareSide)).toBeNull();
    expect(scope.getState(pipMediaModel.$peerTile)).toMatchObject({
      videoKind: "placeholder",
      stream: null,
      videoStatus: null,
    });
    await terminate(scope);
  });

  it("updates actual own mic and camera states through the existing toggles", async () => {
    const local = createFakeStream();
    setWebRtcAdapter(createFakeAdapter({ getUserMedia: async () => local }));
    await connectCallerSession("call-toggles");
    const initialVideo = readStore(pipMediaModel.$selfTile).stream;
    callModel.toggleMic();
    callModel.toggleCamera();
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
      media: { micOn: false, cameraOn: false },
      audioActive: false,
      cameraActive: false,
      audioStatus: null,
      videoStatus: null,
      stream: null,
    });
    expect(local.getTracks().every((track) => !track.enabled)).toBe(true);
    callModel.toggleMic();
    callModel.toggleCamera();
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
      media: { micOn: true, cameraOn: true },
      audioActive: true,
      cameraActive: true,
      stream: initialVideo,
    });
    expect(local.getTracks().every((track) => track.enabled)).toBe(true);
  });

  it("separates selected device states from camera / audio stopped by mobile background capability", async () => {
    const scope = fork({
      values: [
        [callModel.$callPhase, "active"],
        [callModel.$callRole, "tutor"],
        [callModel.$callId, "mobile"],
        [callPresenceModel.$isVisible, false],
        [callPresenceModel.$backgroundCapability, { audio: false, video: false }],
      ],
    });
    await attachStreams(scope, createFakeStream(), createFakeStream());
    expect(scope.getState(pipMediaModel.$selfTile)).toMatchObject({
      media: { micOn: true, cameraOn: true },
      cameraActive: false,
      audioActive: false,
      stream: null,
      audioStatus: "Микрофон временно недоступен",
      videoStatus: "Камера временно недоступна",
    });
    await allSettled(callModel.selfMediaStateChanged, {
      scope,
      params: { ...DEFAULT_SELF_MEDIA_STATE, micOn: false, cameraOn: false },
    });
    expect(scope.getState(pipMediaModel.$selfTile)).toMatchObject({
      audioStatus: null,
      videoStatus: null,
    });
    await allSettled(callModel.callTerminated, {
      scope,
      params: { address: { callId: "mobile", role: "tutor" }, signal: null },
    });
  });

  it("projects a permission denial for the current camera toggle while retaining the existing error notice, then clears on retry", async () => {
    let cameraAllowed = false;
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: async (constraints) => {
          if (constraints.audio && constraints.video)
            throw new DOMException("Unavailable", "NotAllowedError");
          if (constraints.video) {
            if (!cameraAllowed) throw new DOMException("Denied", "NotAllowedError");
            return createFakeStream(["video"]);
          }
          return createFakeStream(["audio"]);
        },
      })
    );
    notificationsModel.hideNotification();
    await connectCallerSession("call-permissions");
    callModel.toggleCamera();
    await settleMicrotasks();
    expect(readStore(notificationsModel.$notification)).toMatchObject({
      message: CAMERA_FAILED_TEXT,
      type: "error",
    });
    expect(readStore(pipMediaModel.$mediaError)).toBe(CAMERA_FAILED_TEXT);
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
      media: { cameraOn: false, cameraAvailable: false },
      stream: null,
      cameraActive: false,
    });
    callModel.toggleMic();
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$mediaError)).toBe(CAMERA_FAILED_TEXT);
    callModel.transportDisconnected("tutor");
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$bannerText)).toContain(RECONNECTING_TEXT);
    expect(readStore(pipMediaModel.$bannerText)).toContain(CAMERA_FAILED_TEXT);
    callPresenceModel.transportReady("tutor");
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$bannerText)).toBe(CAMERA_FAILED_TEXT);
    cameraAllowed = true;
    callModel.toggleCamera();
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$mediaError)).toBeNull();
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
      videoKind: "camera",
      cameraActive: true,
      media: { cameraOn: true, cameraAvailable: true },
    });
  });

  it("ignores a permission rejection from a call that ended before the answer arrived", async () => {
    let rejectCamera: (error: unknown) => void = () => undefined;
    let cameraPending = false;
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: (constraints) => {
          if (constraints.audio && constraints.video) return Promise.reject(new Error("No camera"));
          if (constraints.video) {
            cameraPending = true;
            return new Promise((_, reject) => {
              rejectCamera = reject;
            });
          }
          return Promise.resolve(createFakeStream(["audio"]));
        },
      })
    );
    await connectCallerSession("old-call");
    callModel.toggleCamera();
    await settleMicrotasks();
    expect(cameraPending).toBe(true);
    callModel.hangUp();
    await connectCallerSession("new-call");
    rejectCamera(new DOMException("Denied", "NotAllowedError"));
    await settleMicrotasks();
    expect(readStore(callModel.$callId)).toBe("new-call");
    expect(readStore(pipMediaModel.$mediaError)).toBeNull();
  });

  it("reports a busy track during recovery, clearing it when that device is recovered", async () => {
    const local = createFakeStream();
    let cameraBusy = true;
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: async (constraints) => {
          if (constraints.audio && constraints.video) return local;
          if (constraints.video && cameraBusy) throw new DOMException("Busy", "NotReadableError");
          return createFakeStream(constraints.video ? ["video"] : ["audio"]);
        },
      })
    );
    await connectCallerSession("call-busy");
    notificationsModel.hideNotification();
    endTrackBySystem(local.getVideoTracks()[0]);
    await settleMicrotasks();
    expect(readStore(notificationsModel.$notification)).toMatchObject({
      message: CAMERA_BUSY_TEXT,
      type: "error",
    });
    expect(readStore(pipMediaModel.$mediaError)).toBe(CAMERA_BUSY_TEXT);
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
      stream: null,
      media: { cameraOn: true },
      cameraActive: false,
    });
    cameraBusy = false;
    callPresenceModel.visibilityChanged(false);
    callPresenceModel.visibilityChanged(true);
    await settleMicrotasks();
    expect(readStore(pipMediaModel.$mediaError)).toBeNull();
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
      videoKind: "camera",
      cameraActive: true,
    });
  });

  it("recovers a selected but system-muted microphone and camera from the system enable actions without turning either off", async () => {
    const local = createFakeStream();
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: async (constraints) =>
          constraints.audio && constraints.video
            ? local
            : createFakeStream(constraints.video ? ["video"] : ["audio"]),
      })
    );
    await connectCallerSession("system-media");
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    const owner = { callId: "system-media", opener: opener.window };
    try {
      pipModel.hostMounted(owner);
      pipLifecycleModel.openRequested(owner);
      await settleMicrotasks();
      expect(readStore(pipLifecycleModel.$status)).toBe("open");
      const oldMic = local.getAudioTracks()[0];
      const oldCamera = local.getVideoTracks()[0];
      setTrackMutedBySystem(oldMic, true);
      setTrackMutedBySystem(oldCamera, true);
      expect(browser.setMicrophoneActive).toHaveBeenLastCalledWith(false);
      expect(browser.setCameraActive).toHaveBeenLastCalledWith(false);
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      browser.sessionHandlers.get("togglecamera")?.({});
      await settleMicrotasks();
      const stream = getSession("system-media")?.localStream;
      expect(stream?.getAudioTracks()[0]).not.toBe(oldMic);
      expect(stream?.getVideoTracks()[0]).not.toBe(oldCamera);
      expect(stream?.getAudioTracks()[0]?.enabled).toBe(true);
      expect(stream?.getVideoTracks()[0]?.enabled).toBe(true);
      expect(readStore(callModel.$selfMediaState)).toMatchObject({ micOn: true, cameraOn: true });
      expect(browser.setMicrophoneActive).toHaveBeenLastCalledWith(true);
      expect(browser.setCameraActive).toHaveBeenLastCalledWith(true);
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      expect(readStore(callModel.$selfMediaState).micOn).toBe(false);
    } finally {
      pipModel.hostUnmounted(owner);
      await settleMicrotasks();
      browser.dispose();
      opener.dispose();
    }
  });

  it("reports a failed system microphone retry when the sender refuses replacement and clears it on a successful retry", async () => {
    const local = createFakeStream();
    const refusedMic = createFakeStream(["audio"]);
    const restoredMic = createFakeStream(["audio"]);
    const getUserMedia = vi.fn(async () => local);
    const adapter = createFakeAdapter({ getUserMedia });
    setWebRtcAdapter(adapter);
    await connectCallerSession("system-retry-failed");
    let completeRetry = (_stream: FakeStream) => undefined;
    getUserMedia.mockResolvedValueOnce(refusedMic).mockImplementationOnce(
      () =>
        new Promise<FakeStream>((resolve) => {
          completeRetry = (stream) => {
            resolve(stream);
            return undefined;
          };
        })
    );
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    const owner = { callId: "system-retry-failed", opener: opener.window };
    try {
      pipModel.hostMounted(owner);
      pipLifecycleModel.openRequested(owner);
      await settleMicrotasks();
      const oldMic = local.getAudioTracks()[0];
      const sender = adapter.peerConnections[0]
        .getSenders()
        .find(({ track }) => track === asTrack(oldMic));
      if (!sender) throw new Error("Missing microphone sender");
      sender.replaceTrack.mockRejectedValueOnce(new Error("Sender refused the track"));
      setTrackMutedBySystem(oldMic, true);
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      expect(refusedMic.getAudioTracks()[0].readyState).toBe("ended");
      expect(local.getAudioTracks()[0]).toBe(oldMic);
      expect(readStore(pipMediaModel.$mediaError)).toBe(MIC_FAILED_TEXT);
      expect(readStore(notificationsModel.$notification)).toMatchObject({
        message: MIC_FAILED_TEXT,
        type: "error",
      });
      expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
        media: { micOn: true },
        audioActive: false,
      });
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      expect(readStore(pipMediaModel.$mediaError)).toBeNull();
      expect(readStore(pipMediaModel.$selfTile).audioActive).toBe(false);
      completeRetry(restoredMic);
      await settleMicrotasks();
      expect(local.getAudioTracks()[0]).toBe(restoredMic.getAudioTracks()[0]);
      expect(readStore(pipMediaModel.$mediaError)).toBeNull();
      expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
        media: { micOn: true },
        audioActive: true,
      });
    } finally {
      completeRetry(restoredMic);
      pipModel.hostUnmounted(owner);
      await settleMicrotasks();
      browser.dispose();
      opener.dispose();
    }
  });

  it("releases a microphone recovery still replacing the sender when PiP ends the call", async () => {
    const local = createFakeStream();
    const freshMic = createFakeStream(["audio"]);
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      if (constraints.audio && constraints.video) return local;
      return constraints.video ? createFakeStream(["video"]) : freshMic;
    });
    const adapter = createFakeAdapter({ getUserMedia });
    setWebRtcAdapter(adapter);
    await connectCallerSession("system-recovery-hangup");
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    const owner = { callId: "system-recovery-hangup", opener: opener.window };
    let finishReplacement: () => void = () => undefined;
    try {
      pipModel.hostMounted(owner);
      pipLifecycleModel.openRequested(owner);
      await settleMicrotasks();
      const oldMic = local.getAudioTracks()[0];
      const fresh = freshMic.getAudioTracks()[0];
      const sender = adapter.peerConnections[0]
        .getSenders()
        .find(({ track }) => track === asTrack(oldMic));
      if (!sender) throw new Error("Missing microphone sender");
      sender.replaceTrack.mockImplementationOnce(async (track) => {
        await new Promise<void>((resolve) => {
          finishReplacement = resolve;
        });
        sender.track = track;
      });
      local.getVideoTracks()[0].readyState = "ended";
      setTrackMutedBySystem(oldMic, true);
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      expect(sender.replaceTrack).toHaveBeenCalledWith(fresh);
      expect(fresh.readyState).toBe("live");
      browser.sessionHandlers.get("hangup")?.({});
      await settleMicrotasks();
      const releasedOnHangup = fresh.readyState;
      finishReplacement();
      await settleMicrotasks();
      expect(readStore(callModel.$callPhase)).toBe("idle");
      expect(getSession(owner.callId)).toBeUndefined();
      expect(releasedOnHangup).toBe("ended");
      expect(fresh.readyState).toBe("ended");
      expect(local.getAudioTracks()).toEqual([oldMic]);
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    } finally {
      finishReplacement();
      await settleMicrotasks();
      pipModel.hostUnmounted(owner);
      await settleMicrotasks();
      browser.dispose();
      opener.dispose();
    }
  });

  it.each([false, true])(
    "switches the recovered microphone to a rebuilt WebRTC connection (old replacement rejects: %s)",
    async (rejectOld) => {
      const local = createFakeStream();
      const freshMic = createFakeStream(["audio"]);
      const adapter = createFakeAdapter({
        getUserMedia: async (constraints) =>
          constraints.audio && constraints.video ? local : freshMic,
      });
      setWebRtcAdapter(adapter);
      await connectCallerSession("system-recovery-rebuild");
      const opener = createPictureInPictureWindow();
      const browser = installDocumentPictureInPicture(opener.window);
      const owner = { callId: "system-recovery-rebuild", opener: opener.window };
      let finishReplacement: () => void = () => undefined;
      try {
        pipModel.hostMounted(owner);
        pipLifecycleModel.openRequested(owner);
        await settleMicrotasks();
        const oldMic = local.getAudioTracks()[0];
        const fresh = freshMic.getAudioTracks()[0];
        const sender = adapter.peerConnections[0]
          .getSenders()
          .find(({ track }) => track === asTrack(oldMic));
        if (!sender) throw new Error("Missing microphone sender");
        sender.replaceTrack.mockImplementationOnce(async (track) => {
          await new Promise<void>((resolve) => {
            finishReplacement = resolve;
          });
          if (rejectOld) throw new DOMException("Connection closed", "InvalidStateError");
          sender.track = track;
        });
        setTrackMutedBySystem(oldMic, true);
        browser.sessionHandlers.get("togglemicrophone")?.({});
        await settleMicrotasks();
        expect(sender.replaceTrack).toHaveBeenCalledWith(fresh);
        receive({ type: "call_peer_resumed", callId: owner.callId, sessionRestart: true });
        await settleMicrotasks();
        const pc = adapter.peerConnections[1];
        expect(getSession(owner.callId)?.pc).toBe(pc);
        expect(pc.getSenders().find(({ track }) => track?.kind === "audio")?.track).toBe(oldMic);
        finishReplacement();
        await settleMicrotasks();
        expect(pc.getSenders().find(({ track }) => track?.kind === "audio")?.track).toBe(fresh);
        expect(local.getAudioTracks()[0]).toBe(fresh);
        expect(fresh.readyState).toBe("live");
        expect(oldMic.readyState).toBe("ended");
        expect(readStore(pipMediaModel.$selfTile).audioActive).toBe(true);
      } finally {
        finishReplacement();
        await settleMicrotasks();
        pipModel.hostUnmounted(owner);
        await settleMicrotasks();
        browser.dispose();
        opener.dispose();
      }
    }
  );

  it("does not report a stale microphone busy error after the old track resumes during camera recovery", async () => {
    const local = createFakeStream();
    let provideCamera: (stream: FakeStream) => void = () => undefined;
    let cameraPending = false;
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: (constraints) => {
          if (constraints.audio && constraints.video) return Promise.resolve(local);
          if (constraints.video) {
            cameraPending = true;
            return new Promise((resolve) => {
              provideCamera = resolve;
            });
          }
          return Promise.reject(new DOMException("Busy", "NotReadableError"));
        },
      })
    );
    await connectCallerSession("system-recovery-stale-error");
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    const owner = { callId: "system-recovery-stale-error", opener: opener.window };
    try {
      pipModel.hostMounted(owner);
      pipLifecycleModel.openRequested(owner);
      await settleMicrotasks();
      notificationsModel.hideNotification();
      const mic = local.getAudioTracks()[0];
      local.getVideoTracks()[0].readyState = "ended";
      setTrackMutedBySystem(mic, true);
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      expect(cameraPending).toBe(true);
      setTrackMutedBySystem(mic, false);
      expect(readStore(pipMediaModel.$selfTile).audioActive).toBe(true);
      provideCamera(createFakeStream(["video"]));
      await settleMicrotasks();
      expect(readStore(pipMediaModel.$selfTile).cameraActive).toBe(true);
      expect(readStore(pipMediaModel.$mediaError)).toBeNull();
      expect(readStore(notificationsModel.$notification)).not.toMatchObject({
        message: MIC_BUSY_TEXT,
      });
    } finally {
      provideCamera(createFakeStream(["video"]));
      await settleMicrotasks();
      pipModel.hostUnmounted(owner);
      await settleMicrotasks();
      browser.dispose();
      opener.dispose();
    }
  });

  it("does not request the next stopped device after PiP ends a call during a failed recovery request", async () => {
    const local = createFakeStream();
    let rejectMic: (error: unknown) => void = () => undefined;
    const getUserMedia = vi.fn((constraints: MediaStreamConstraints): Promise<FakeStream> => {
      if (constraints.audio && constraints.video) return Promise.resolve(local);
      if (constraints.video) return Promise.resolve(createFakeStream(["video"]));
      return new Promise((_, reject) => {
        rejectMic = reject;
      });
    });
    setWebRtcAdapter(createFakeAdapter({ getUserMedia }));
    await connectCallerSession("system-recovery-rejected");
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    const owner = { callId: "system-recovery-rejected", opener: opener.window };
    const denied = new DOMException("Denied", "NotAllowedError");
    try {
      pipModel.hostMounted(owner);
      pipLifecycleModel.openRequested(owner);
      await settleMicrotasks();
      local.getVideoTracks()[0].readyState = "ended";
      setTrackMutedBySystem(local.getAudioTracks()[0], true);
      browser.sessionHandlers.get("togglemicrophone")?.({});
      await settleMicrotasks();
      expect(getUserMedia).toHaveBeenCalledTimes(2);
      browser.sessionHandlers.get("hangup")?.({});
      await settleMicrotasks();
      expect(readStore(callModel.$callPhase)).toBe("idle");
      rejectMic(denied);
      await settleMicrotasks();
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    } finally {
      rejectMic(denied);
      await settleMicrotasks();
      pipModel.hostUnmounted(owner);
      await settleMicrotasks();
      browser.dispose();
      opener.dispose();
    }
  });

  it("reports suspension and recovers a camera first acquired through PiP after an audio-only start", async () => {
    const sent = installTransport();
    const firstCamera = createFakeStream(["video"]);
    const recoveredCamera = createFakeStream(["video"]);
    let cameraRequests = 0;
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: async (constraints) => {
          if (constraints.audio && constraints.video)
            throw new DOMException("Denied", "NotAllowedError");
          if (constraints.video) return cameraRequests++ === 0 ? firstCamera : recoveredCamera;
          return createFakeStream(["audio"]);
        },
      })
    );
    await connectCallerSession("system-new-camera");
    const opener = createPictureInPictureWindow();
    const browser = installDocumentPictureInPicture(opener.window);
    const owner = { callId: "system-new-camera", opener: opener.window };
    try {
      pipModel.hostMounted(owner);
      pipLifecycleModel.openRequested(owner);
      await settleMicrotasks();
      expect(readStore(callModel.$selfMediaState).cameraOn).toBe(false);
      browser.sessionHandlers.get("togglecamera")?.({});
      await settleMicrotasks();
      const camera = firstCamera.getVideoTracks()[0];
      expect(getSession(owner.callId)?.cameraTrack).toBe(camera);
      expect(readStore(pipMediaModel.$selfTile).cameraActive).toBe(true);
      setTrackMutedBySystem(camera, true);
      await settleMicrotasks();
      const suspended = readStore(callPresenceModel.$selfPresence);
      const suspensionReported = sent.some(
        (signal) => signal.type === "presence_update" && signal.videoSuspended
      );
      setTrackMutedBySystem(camera, false);
      await settleMicrotasks();
      expect(readStore(callPresenceModel.$selfPresence).videoSuspended).toBe(false);
      endTrackBySystem(camera);
      await settleMicrotasks();
      expect(suspended).toMatchObject({ presence: "on_screen", videoSuspended: true });
      expect(suspensionReported).toBe(true);
      expect(getSession(owner.callId)?.cameraTrack).toBe(recoveredCamera.getVideoTracks()[0]);
      expect(readStore(pipMediaModel.$selfTile).cameraActive).toBe(true);
    } finally {
      pipModel.hostUnmounted(owner);
      await settleMicrotasks();
      browser.dispose();
      opener.dispose();
    }
  });

  it("shows a replaced microphone as restored while the camera recovery is still waiting", async () => {
    const local = createFakeStream();
    let provideCamera: (stream: FakeStream) => void = () => undefined;
    let cameraPending = false;
    setWebRtcAdapter(
      createFakeAdapter({
        getUserMedia: (constraints) => {
          if (constraints.audio && constraints.video) return Promise.resolve(local);
          if (constraints.video) {
            cameraPending = true;
            return new Promise((resolve) => {
              provideCamera = resolve;
            });
          }
          return Promise.resolve(createFakeStream(["audio"]));
        },
      })
    );
    await connectCallerSession("recovery-progress");
    const oldMic = local.getAudioTracks()[0];
    oldMic.readyState = "ended";
    local.getVideoTracks()[0].readyState = "ended";
    callPresenceModel.visibilityChanged(false);
    callPresenceModel.visibilityChanged(true);
    try {
      await settleMicrotasks();
      expect(cameraPending).toBe(true);
      expect(local.getAudioTracks()[0]).not.toBe(oldMic);
      expect(readStore(pipMediaModel.$selfTile)).toMatchObject({
        audioActive: true,
        audioStatus: null,
        cameraActive: false,
      });
    } finally {
      provideCamera(createFakeStream(["video"]));
      await settleMicrotasks();
    }
    expect(readStore(pipMediaModel.$selfTile)).toMatchObject({ cameraActive: true });
  });
});
