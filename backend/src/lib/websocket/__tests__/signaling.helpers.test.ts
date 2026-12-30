import {
  ICE_CANDIDATE_MAX_LENGTH,
  ICE_FIELD_MAX_LENGTH,
  INVITE_ID_MAX_LENGTH,
  LESSON_ID_MAX_LENGTH,
  OFFER_ID_MAX_LENGTH,
  PUSH_ENDPOINT_MAX_LENGTH,
} from "../signaling.constants";
import { parseCallSignal, toIceCandidate, toSessionDescription } from "../signaling.helpers";

const CANDIDATE = {
  candidate: "candidate:1 1 udp 1 10.0.0.1 5000 typ host",
  sdpMid: "0",
  sdpMLineIndex: 0,
};

describe("toIceCandidate", () => {
  it("should keep only the known candidate fields", () => {
    expect(toIceCandidate({ ...CANDIDATE, extra: 1 })).toEqual({
      ...CANDIDATE,
      usernameFragment: null,
    });
  });

  it("should reject a candidate that is not a string or is too long", () => {
    expect(toIceCandidate({ candidate: 1 })).toBeNull();
    expect(toIceCandidate({ candidate: "c".repeat(ICE_CANDIDATE_MAX_LENGTH + 1) })).toBeNull();
  });

  it("should reject an oversized sdpMid or usernameFragment", () => {
    const long = "m".repeat(ICE_FIELD_MAX_LENGTH + 1);
    expect(toIceCandidate({ ...CANDIDATE, sdpMid: long })).toBeNull();
    expect(toIceCandidate({ ...CANDIDATE, usernameFragment: long })).toBeNull();
  });

  it("should reject a negative or fractional sdpMLineIndex", () => {
    expect(toIceCandidate({ ...CANDIDATE, sdpMLineIndex: -1 })).toBeNull();
    expect(toIceCandidate({ ...CANDIDATE, sdpMLineIndex: 1.5 })).toBeNull();
  });

  it("should reject non-object candidates", () => {
    expect(toIceCandidate(null)).toBeNull();
    expect(toIceCandidate(["candidate"])).toBeNull();
  });
});

describe("toSessionDescription", () => {
  it("should accept offers and answers with a string sdp", () => {
    expect(toSessionDescription({ type: "answer", sdp: "v=0", extra: true })).toEqual({
      type: "answer",
      sdp: "v=0",
    });
  });

  it("should reject other description types", () => {
    expect(toSessionDescription({ type: "rollback", sdp: "" })).toBeNull();
  });
});

describe("parseCallSignal", () => {
  it("should keep only route, protocol, and bounded counters from transport telemetry", () => {
    const sample = { type: "call_transport_sample", callId: "c-1", sampledAt: 12, route: "relay" };
    const window = { durationMs: 5_000, bytesSent: 1_000, bytesReceived: 0 };
    expect(
      parseCallSignal({
        ...sample,
        relayProtocol: "tls",
        window: { ...window, address: "203.0.113.1" },
        sdp: "test",
        participantId: "other",
      })
    ).toEqual({ ...sample, relayProtocol: "tls", window });

    expect(
      parseCallSignal({
        ...sample,
        relayProtocol: "unknown",
        window: { ...window, bytesSent: Number.MAX_SAFE_INTEGER },
      })
    ).toEqual(sample);
    expect(parseCallSignal({ ...sample, window: { ...window, durationMs: 0 } })).toEqual(sample);
    expect(parseCallSignal({ ...sample, sampledAt: Number.POSITIVE_INFINITY })).toBeNull();
    expect(parseCallSignal({ ...sample, route: "unknown" })).toBeNull();
  });

  it("should preserve a valid offer id and accept legacy descriptions", () => {
    const message = { type: "webrtc_answer", callId: "c-1", sdp: { type: "answer", sdp: "v=0" } };
    expect(parseCallSignal(message)).toEqual(message);
    const tagged = { ...message, offerId: "offer-1" };
    expect(parseCallSignal(tagged)).toEqual(tagged);
    expect(parseCallSignal({ ...message, offerId: "" })).toBeNull();
    expect(
      parseCallSignal({ ...message, offerId: "x".repeat(OFFER_ID_MAX_LENGTH + 1) })
    ).toBeNull();
  });

  it("preserves the optional separate-screen flag and accepts legacy media states", () => {
    const legacy = {
      type: "call_media_state",
      callId: "c-1",
      micOn: true,
      cameraOn: true,
      screenSharing: true,
      cameraAvailable: true,
    };
    expect(parseCallSignal(legacy)).toStrictEqual(legacy);
    for (const screenSharingSeparate of [true, false]) {
      const message = { ...legacy, screenSharingSeparate };
      expect(parseCallSignal(message)).toStrictEqual(message);
    }
    expect(parseCallSignal({ ...legacy, screenSharingSeparate: "yes" })).toBeNull();
  });

  it("validates independent call-scoped suspension and drops it from participant presence", () => {
    const media = {
      type: "call_media_state",
      callId: "c-1",
      micOn: true,
      cameraOn: true,
      screenSharing: true,
      screenSharingSeparate: true,
      cameraAvailable: true,
    };
    const flags = { cameraSuspended: true, screenSuspended: false };
    expect(parseCallSignal({ ...media, ...flags })).toStrictEqual({ ...media, ...flags });
    expect(parseCallSignal({ ...media, cameraSuspended: "yes" })).toBeNull();
    expect(parseCallSignal({ ...media, screenSuspended: 1 })).toBeNull();
    const presence = {
      type: "presence_update",
      presence: "on_screen",
      audioSuspended: false,
      videoSuspended: false,
    };
    expect(parseCallSignal({ ...presence, ...flags })).toStrictEqual(presence);
  });

  it("should reject call_media_state with non-boolean flags", () => {
    expect(
      parseCallSignal({
        type: "call_media_state",
        callId: "c-1",
        micOn: "yes",
        cameraOn: true,
        screenSharing: false,
        cameraAvailable: true,
      })
    ).toBeNull();
    expect(
      parseCallSignal({
        type: "call_media_state",
        callId: "c-1",
        micOn: true,
        cameraOn: true,
        screenSharing: false,
      })
    ).toBeNull();
    expect(
      parseCallSignal({
        type: "call_media_state",
        callId: "c-1",
        micOn: true,
        cameraOn: true,
        screenSharing: false,
        cameraAvailable: "no",
      })
    ).toBeNull();
  });

  it("should reject signals without a callId and unknown types", () => {
    expect(parseCallSignal({ type: "call_accept" })).toBeNull();
    expect(parseCallSignal({ type: "ping", callId: "c-1" })).toBeNull();
  });

  it("should accept an invite without a target and drop an empty target", () => {
    expect(parseCallSignal({ type: "call_invite", inviteId: "i-1" })).toEqual({
      type: "call_invite",
      inviteId: "i-1",
    });
    expect(
      parseCallSignal({ type: "call_invite", inviteId: "i-1", targetStudentId: "" })
    ).toBeNull();
  });

  it("should keep the lessonId of an invite with and without a target", () => {
    expect(
      parseCallSignal({
        type: "call_invite",
        inviteId: "i-1",
        targetStudentId: "s-1",
        lessonId: "l-1",
      })
    ).toEqual({ type: "call_invite", inviteId: "i-1", targetStudentId: "s-1", lessonId: "l-1" });
    expect(parseCallSignal({ type: "call_invite", inviteId: "i-1", lessonId: "l-1" })).toEqual({
      type: "call_invite",
      inviteId: "i-1",
      lessonId: "l-1",
    });
    expect(
      parseCallSignal({
        type: "call_invite",
        inviteId: "i-1",
        lessonId: "l".repeat(LESSON_ID_MAX_LENGTH),
      })
    ).toEqual({ type: "call_invite", inviteId: "i-1", lessonId: "l".repeat(LESSON_ID_MAX_LENGTH) });
  });

  it("should drop an invite with an unusable lessonId", () => {
    expect(parseCallSignal({ type: "call_invite", inviteId: "i-1", lessonId: "" })).toBeNull();
    expect(parseCallSignal({ type: "call_invite", inviteId: "i-1", lessonId: 42 })).toBeNull();
    expect(parseCallSignal({ type: "call_invite", inviteId: "i-1", lessonId: null })).toBeNull();
    expect(
      parseCallSignal({
        type: "call_invite",
        inviteId: "i-1",
        targetStudentId: "s-1",
        lessonId: "l".repeat(LESSON_ID_MAX_LENGTH + 1),
      })
    ).toBeNull();
  });

  it("should drop an invite without a usable inviteId", () => {
    expect(parseCallSignal({ type: "call_invite" })).toBeNull();
    expect(parseCallSignal({ type: "call_invite", inviteId: "" })).toBeNull();
    expect(
      parseCallSignal({ type: "call_invite", inviteId: "i".repeat(INVITE_ID_MAX_LENGTH + 1) })
    ).toBeNull();
  });

  it("should strip unknown fields from simple signals", () => {
    expect(parseCallSignal({ type: "call_hangup", callId: "c-1", junk: 1 })).toEqual({
      type: "call_hangup",
      callId: "c-1",
    });
  });

  it.each(["call_accept", "call_reject"] as const)(
    "should keep the push endpoint of the device that sent %s",
    (type) => {
      const pushEndpoint = `https://push.example.com/${"e".repeat(64)}`;

      expect(parseCallSignal({ type, callId: "c-1", pushEndpoint })).toEqual({
        type,
        callId: "c-1",
        pushEndpoint,
      });
      expect(
        parseCallSignal({ type, callId: "c-1", pushEndpoint: "e".repeat(PUSH_ENDPOINT_MAX_LENGTH) })
      ).toEqual({ type, callId: "c-1", pushEndpoint: "e".repeat(PUSH_ENDPOINT_MAX_LENGTH) });
    }
  );

  it.each(["call_accept", "call_reject"] as const)(
    "should keep %s and drop an unusable push endpoint",
    (type) => {
      [
        "",
        42,
        null,
        { url: "https://push.example.com/x" },
        "e".repeat(PUSH_ENDPOINT_MAX_LENGTH + 1),
      ].forEach((pushEndpoint) => {
        expect(parseCallSignal({ type, callId: "c-1", pushEndpoint })).toEqual({
          type,
          callId: "c-1",
        });
      });
    }
  );

  it("should not take a push endpoint from other call signals", () => {
    expect(
      parseCallSignal({
        type: "call_cancel",
        callId: "c-1",
        pushEndpoint: "https://push.example.com/x",
      })
    ).toEqual({ type: "call_cancel", callId: "c-1" });
  });

  it("should keep a known hangup reason and drop an unknown one", () => {
    expect(
      parseCallSignal({ type: "call_hangup", callId: "c-1", reason: "media_unavailable" })
    ).toEqual({ type: "call_hangup", callId: "c-1", reason: "media_unavailable" });
    expect(parseCallSignal({ type: "call_hangup", callId: "c-1", reason: "<b>" })).toEqual({
      type: "call_hangup",
      callId: "c-1",
    });
  });

  it("should accept a presence_update without a callId", () => {
    expect(
      parseCallSignal({
        type: "presence_update",
        presence: "background",
        audioSuspended: true,
        videoSuspended: false,
        callId: "ignored",
      })
    ).toEqual({
      type: "presence_update",
      presence: "background",
      audioSuspended: true,
      videoSuspended: false,
    });
    expect(
      parseCallSignal({
        type: "presence_update",
        presence: "on_screen",
        audioSuspended: false,
        videoSuspended: false,
      })
    ).toEqual({
      type: "presence_update",
      presence: "on_screen",
      audioSuspended: false,
      videoSuspended: false,
    });
  });

  it("should drop a presence_update with an unknown presence or non-boolean flags", () => {
    const valid = { type: "presence_update", audioSuspended: false, videoSuspended: false };
    expect(parseCallSignal({ ...valid, presence: "disconnected" })).toBeNull();
    expect(parseCallSignal({ ...valid, presence: "hidden" })).toBeNull();
    expect(parseCallSignal({ ...valid })).toBeNull();
    expect(parseCallSignal({ ...valid, presence: "background", audioSuspended: "yes" })).toBeNull();
    expect(parseCallSignal({ ...valid, presence: "background", videoSuspended: 1 })).toBeNull();
    expect(
      parseCallSignal({ type: "presence_update", presence: "background", audioSuspended: true })
    ).toBeNull();
  });

  it("should accept a call_sync, which carries nothing", () => {
    expect(parseCallSignal({ type: "call_sync", callId: "c-1", junk: 1 })).toEqual({
      type: "call_sync",
    });
  });

  it("should accept a call_resume with a boolean sessionRestart", () => {
    expect(
      parseCallSignal({ type: "call_resume", callId: "c-1", sessionRestart: true, extra: 1 })
    ).toEqual({ type: "call_resume", callId: "c-1", sessionRestart: true });
    expect(parseCallSignal({ type: "call_resume", callId: "c-1", sessionRestart: false })).toEqual({
      type: "call_resume",
      callId: "c-1",
      sessionRestart: false,
    });
  });

  it("should drop a call_resume without a callId or a boolean sessionRestart", () => {
    expect(parseCallSignal({ type: "call_resume", callId: "c-1" })).toBeNull();
    expect(
      parseCallSignal({ type: "call_resume", callId: "c-1", sessionRestart: "true" })
    ).toBeNull();
    expect(parseCallSignal({ type: "call_resume", sessionRestart: true })).toBeNull();
    expect(parseCallSignal({ type: "call_resume", callId: "", sessionRestart: true })).toBeNull();
  });
});
