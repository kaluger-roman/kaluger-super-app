import type { CallerKindValue, CallTransportSample } from "../../types";
import { toBitrate, TURN_RELAY_PROTOCOL_FLAGS } from "../callRecord";
import type { CallTransportSummary } from "../callRecord";
import { TRANSPORT_SAMPLE_TIMING_TOLERANCE_MS } from "./callSignaling.constants";
import type { LiveCall, LiveCallTransport } from "./callSignaling.types";

export const observeCallTransport = (
  call: LiveCall,
  kind: CallerKindValue,
  sample: CallTransportSample,
  connection: object | undefined
): void => {
  if (call.status === "ringing" || call.disconnectedAt[kind]) return;

  const transport: LiveCallTransport = (call.transport ??= {
    route: "DIRECT",
    protocolFlags: 0,
    lastSample: {},
  });
  const last = transport.lastSample[kind];
  if (last && sample.sampledAt <= last.at) return;
  transport.lastSample[kind] = { at: sample.sampledAt, connection };
  if (sample.route === "direct") return;

  transport.route = "RELAY";
  if (sample.relayProtocol)
    transport.protocolFlags |= TURN_RELAY_PROTOCOL_FLAGS[sample.relayProtocol];
  if (!sample.window || !call.connectedAt) return;

  const { durationMs, bytesSent, bytesReceived } = sample.window;
  const measuredMs = transport.bitrate?.measuredMsByRole[kind] ?? 0;
  const elapsedMs = Math.max(0, Date.now() - call.connectedAt.getTime());
  // A new connection can reset sample order, but it does not extend the call's measurement budget.
  if (
    (last && durationMs > sample.sampledAt - last.at + TRANSPORT_SAMPLE_TIMING_TOLERANCE_MS) ||
    measuredMs + durationMs > elapsedMs + TRANSPORT_SAMPLE_TIMING_TOLERANCE_MS
  ) {
    return;
  }

  const totals = (transport.bitrate ??= {
    measuredMsByRole: {},
    bytesSent: 0n,
    bytesReceived: 0n,
    peakSendBps: 0,
    peakReceiveBps: 0,
  });
  totals.measuredMsByRole[kind] = measuredMs + durationMs;
  totals.bytesSent += BigInt(bytesSent);
  totals.bytesReceived += BigInt(bytesReceived);
  totals.peakSendBps = Math.max(totals.peakSendBps, toBitrate(bytesSent, durationMs));
  totals.peakReceiveBps = Math.max(totals.peakReceiveBps, toBitrate(bytesReceived, durationMs));
};

// An authorized restart on another page or device may start a new monotonic clock.
export const resetTransportSampleOrder = (
  call: LiveCall,
  kind: CallerKindValue,
  connection: object
): void => {
  const last = call.transport?.lastSample;
  if (last && last[kind]?.connection !== connection) delete last[kind];
};

export const summarizeCallTransport = (
  transport: LiveCallTransport | undefined
): CallTransportSummary | undefined => {
  if (!transport) return undefined;
  const { route, protocolFlags, bitrate } = transport;
  return {
    mediaRoute: route,
    relayProtocols: protocolFlags || null,
    relayMeasuredMs: bitrate
      ? BigInt(bitrate.measuredMsByRole.tutor ?? 0) + BigInt(bitrate.measuredMsByRole.student ?? 0)
      : undefined,
    relayBytesSent: bitrate?.bytesSent,
    relayBytesReceived: bitrate?.bytesReceived,
    relayPeakSendBps: bitrate?.peakSendBps,
    relayPeakReceiveBps: bitrate?.peakReceiveBps,
  };
};
