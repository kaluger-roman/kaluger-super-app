import { afterEach, describe, expect, it, vi } from "vitest";

import {
  observeTransport,
  readTransportPair,
  resetTransportSample,
  toTransportSample,
} from "../callTransportStats.helpers";
import type { TransportStats } from "../callTransportStats.types";
import { attachPeerConnection } from "../peerSession.helpers";
import type { TurnRelayProtocol } from "../signaling.types";
import { resetCallTransportsForTests, setCallTransport } from "../transport.helpers";
import { getSession, resetWebRtcAdapter, setWebRtcAdapter, stopSession } from "../webrtc.helpers";
import { createFakeAdapter } from "./fakeWebrtc";

const CALL_ID = "test-call";

const statsReport = (
  options: {
    localType?: RTCIceCandidateType;
    remoteType?: RTCIceCandidateType;
    relayProtocol?: TurnRelayProtocol;
    pairId?: string;
    pairChanges?: number;
    generation?: string;
    timestamp?: number;
    bytesSent?: number;
    bytesReceived?: number;
  } = {}
): RTCStatsReport => {
  const {
    localType = "host",
    remoteType = "srflx",
    relayProtocol,
    pairId = "pair-1",
    pairChanges = 1,
    generation = "ice-1",
    timestamp = 10_000,
    bytesSent = 500,
    bytesReceived = 300,
  } = options;
  const transport: TransportStats = {
    id: "transport",
    type: "transport",
    timestamp,
    dtlsState: "connected",
    selectedCandidatePairId: pairId,
    selectedCandidatePairChanges: pairChanges,
    iceLocalUsernameFragment: generation,
  };
  const pair: RTCIceCandidatePairStats = {
    id: pairId,
    type: "candidate-pair",
    timestamp,
    transportId: transport.id,
    state: "succeeded",
    localCandidateId: "local",
    remoteCandidateId: "remote",
    bytesSent,
    bytesReceived,
  };
  const local = {
    id: "local",
    type: "local-candidate" as const,
    timestamp,
    candidateType: localType,
    relayProtocol,
    address: "203.0.113.1",
  };
  const remote = {
    id: "remote",
    type: "remote-candidate" as const,
    timestamp,
    candidateType: remoteType,
    relayProtocol: "tls",
  };
  return new Map<string, RTCStats>([
    [transport.id, transport],
    [pair.id, pair],
    [local.id, local],
    [remote.id, remote],
  ]);
};

const snapshot = (options?: Parameters<typeof statsReport>[0]) => {
  const value = readTransportPair(statsReport(options));
  if (!value) throw new Error("Expected an ICE pair");
  return value;
};

describe("selected ICE pair telemetry", () => {
  it("reports a direct route immediately even without a byte interval", () => {
    expect(toTransportSample(CALL_ID, snapshot())).toEqual({
      type: "call_transport_sample",
      callId: CALL_ID,
      sampledAt: 10_000,
      route: "direct",
    });
  });

  it.each(["udp", "tcp", "tls"] as const)(
    "reports %s from the local relay candidate only",
    (relayProtocol) => {
      const relay = snapshot({ localType: "relay", relayProtocol });
      expect(toTransportSample(CALL_ID, relay)).toEqual({
        type: "call_transport_sample",
        callId: CALL_ID,
        sampledAt: 10_000,
        route: "relay",
        relayProtocol,
      });
      expect(toTransportSample(CALL_ID, snapshot({ remoteType: "relay" }))).toEqual({
        type: "call_transport_sample",
        callId: CALL_ID,
        sampledAt: 10_000,
        route: "relay",
      });
    }
  );

  it("computes separate directional deltas for consecutive measurements of one relay pair", () => {
    const first = snapshot({ remoteType: "relay" });
    const next = snapshot({
      remoteType: "relay",
      timestamp: 15_000,
      bytesSent: 125_500,
      bytesReceived: 300,
    });
    expect(toTransportSample(CALL_ID, next, first)).toMatchObject({
      sampledAt: 15_000,
      window: { durationMs: 5_000, bytesSent: 125_000, bytesReceived: 0 },
    });
  });

  it.each([
    ["pair change", { pairId: "pair-2" }],
    ["pair selected again", { pairChanges: 3 }],
    ["ICE restart", { generation: "ice-2" }],
    ["counter reset", { bytesReceived: 0 }],
    ["long pause", { timestamp: 50_001 }],
  ] as const)("starts a new interval after %s", (_, changed) => {
    const previous = snapshot({ localType: "relay", relayProtocol: "udp" });
    const next = snapshot({
      localType: "relay",
      relayProtocol: "udp",
      timestamp: 15_000,
      bytesSent: 1_000,
      bytesReceived: 2_000,
      ...changed,
    });
    expect(toTransportSample(CALL_ID, next, previous)).not.toHaveProperty("window");
  });

  it("does not infer a direct route when the selected pair or a candidate is missing", () => {
    const report = new Map<string, RTCStats>(statsReport());
    report.delete("remote");
    expect(readTransportPair(report)).toBeUndefined();
    report.delete("pair-1");
    expect(readTransportPair(report)).toBeUndefined();
  });
});

describe("transport sampling during a call", () => {
  afterEach(() => {
    stopSession(CALL_ID);
    resetCallTransportsForTests();
    resetWebRtcAdapter();
  });

  const setup = (getStats: () => Promise<RTCStatsReport>): RTCPeerConnection => {
    setWebRtcAdapter(createFakeAdapter());
    attachPeerConnection(
      { callId: CALL_ID, role: "student", iceServers: [], polite: true },
      vi.fn()
    );
    const pc = getSession(CALL_ID)?.pc;
    if (!pc) throw new Error("Expected a peer connection");
    return Object.assign(pc, { connectionState: "connected", getStats });
  };

  it("continues after stats and send failures, using the session role", async () => {
    const getStats = vi
      .fn<() => Promise<RTCStatsReport>>()
      .mockRejectedValueOnce(new Error("stats unavailable"))
      .mockResolvedValue(statsReport({ localType: "relay", relayProtocol: "udp" }));
    setup(getStats);
    const tutorSend = vi.fn();
    const studentSend = vi.fn().mockImplementationOnce(() => {
      throw new Error("socket closed");
    });
    setCallTransport("tutor", tutorSend, tutorSend);
    setCallTransport("student", studentSend, studentSend);

    await observeTransport(CALL_ID);
    expect(studentSend).not.toHaveBeenCalled();
    await observeTransport(CALL_ID);
    await observeTransport(CALL_ID);

    expect(tutorSend).not.toHaveBeenCalled();
    expect(studentSend).toHaveBeenCalledTimes(2);
    expect(studentSend).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "call_transport_sample",
        callId: CALL_ID,
        route: "relay",
        relayProtocol: "udp",
      })
    );
    expect(getSession(CALL_ID)?.pc.connectionState).toBe("connected");
  });

  it("ignores an in-flight result after the ICE baseline is reset", async () => {
    let finishStats: ((report: RTCStatsReport) => void) | undefined;
    const pc = setup(
      () =>
        new Promise<RTCStatsReport>((resolve) => {
          finishStats = resolve;
        })
    );
    const send = vi.fn();
    setCallTransport("student", send, send);
    const oldMeasurement = observeTransport(CALL_ID);
    resetTransportSample(pc);
    finishStats?.(statsReport());
    await oldMeasurement;
    expect(send).not.toHaveBeenCalled();
  });

  it("uses the sampled pair clock for both the ending timestamp and window when getStats is delayed", async () => {
    let finishStats: ((report: RTCStatsReport) => void) | undefined;
    const first = statsReport({ localType: "relay", bytesSent: 500, timestamp: 10_000 });
    const getStats = vi
      .fn<() => Promise<RTCStatsReport>>()
      .mockResolvedValueOnce(first)
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            finishStats = resolve;
          })
      );
    setup(getStats);
    const send = vi.fn();
    setCallTransport("student", send, send);

    await observeTransport(CALL_ID);
    const measurement = observeTransport(CALL_ID);
    finishStats?.(statsReport({ localType: "relay", bytesSent: 1_500, timestamp: 16_200 }));
    await measurement;

    expect(send.mock.calls.map(([sample]) => sample.sampledAt)).toEqual([10_000, 16_200]);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ window: { durationMs: 6_200, bytesSent: 1_000, bytesReceived: 0 } })
    );
  });
});
