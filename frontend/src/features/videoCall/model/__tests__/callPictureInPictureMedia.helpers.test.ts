import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONNECTING_TEXT, RECONNECTING_TEXT } from "../../videoCall.constants";
import { DEFAULT_SELF_MEDIA_STATE } from "../call.constants";
import { readObservation, toParticipant } from "../callPictureInPictureMedia.helpers";
import type {
  CallPictureInPictureMediaSources,
  ParticipantMediaSource,
} from "../callPictureInPictureMedia.types";
import { resetWebRtcAdapter, setWebRtcAdapter } from "../webrtc.helpers";
import { createFakeAdapter, createFakeStream, createFakeTrack } from "./fakeWebrtc";
import type { FakeStream } from "./fakeWebrtc";

const asStream = (stream: FakeStream) => stream as unknown as MediaStream;

beforeEach(() => {
  setWebRtcAdapter(createFakeAdapter());
});
afterEach(() => {
  resetWebRtcAdapter();
  vi.restoreAllMocks();
});

describe("features/videoCall/model PiP media observation", () => {
  it("reuses display streams on status changes, replacing them on track identity changes", () => {
    const remote = createFakeStream(["video"]);
    const initialTrack = remote.getVideoTracks()[0];
    const sources: CallPictureInPictureMediaSources = {
      address: { callId: "call", role: "tutor" },
      phase: "active",
      local: null,
      localTile: null,
      remoteScreen: null,
      screen: null,
      remote: asStream(remote),
    };
    const changed = vi.fn();
    const first = readObservation(sources, null, changed);
    expect(first?.peerVideo.stream?.getTracks()).toEqual([initialTrack]);

    initialTrack.muted = true;
    const muted = readObservation(sources, first, changed);
    expect(muted?.peerVideo.active).toBe(false);
    expect(muted?.peerVideo.stream).toBe(first?.peerVideo.stream);
    const nextTrack = createFakeTrack("video");
    remote.addTrack(nextTrack);
    const next = readObservation(sources, muted, changed);
    expect(next?.peerVideo.stream).not.toBe(muted?.peerVideo.stream);
    expect(next?.peerVideo.stream?.getTracks()).toEqual([nextTrack]);
    expect(next?.peerVideo.active).toBe(true);

    initialTrack.dispatch("unmute");
    expect(changed).not.toHaveBeenCalled();
    nextTrack.dispatch("mute");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(readObservation({ ...sources, phase: "idle" }, next, changed)).toBeNull();
    nextTrack.dispatch("unmute");
    remote.dispatch("removetrack");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(initialTrack.stop).not.toHaveBeenCalled();
    expect(nextTrack.stop).not.toHaveBeenCalled();
  });

  it("keeps selected off, connecting and actual unavailable camera states distinct", () => {
    const input: ParticipantMediaSource = {
      name: "Ученик",
      isSelf: false,
      media: DEFAULT_SELF_MEDIA_STATE,
      phase: "connecting",
      sharing: false,
      video: null,
      camera: null,
      audio: null,
      videoInterruption: null,
      audioInterruption: null,
      cameraSuspended: false,
    };
    expect(toParticipant(input)).toMatchObject({
      videoKind: "placeholder",
      stream: null,
      videoStatus: CONNECTING_TEXT,
      audioActive: false,
      audioStatus: CONNECTING_TEXT,
    });
    expect(toParticipant({ ...input, phase: "active" })).toMatchObject({
      media: { cameraOn: true },
      videoStatus: RECONNECTING_TEXT,
      cameraActive: false,
    });
    expect(
      toParticipant({
        ...input,
        phase: "active",
        media: { ...input.media, cameraOn: false, micOn: false },
      })
    ).toMatchObject({
      media: { cameraOn: false, micOn: false },
      videoStatus: null,
      audioStatus: null,
      cameraActive: false,
      audioActive: false,
    });
  });
});
