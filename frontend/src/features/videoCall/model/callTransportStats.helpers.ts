import { MAX_TRANSPORT_WINDOW_MS, MIN_TRANSPORT_WINDOW_MS } from "./callTransportStats.constants";
import type {
  IceCandidateStats,
  TransportPairSnapshot,
  TransportSampling,
  TransportStats,
} from "./callTransportStats.types";
import type { CallTransportSample, TransportBitrateWindow } from "./signaling.types";
import { sendToRoles } from "./transport.helpers";
import { getSession } from "./webrtc.helpers";

const isDirectCandidate = (kind: RTCIceCandidateType | undefined): boolean =>
  kind === "host" || kind === "srflx" || kind === "prflx";

const toSelectedPair = (
  report: ReadonlyMap<string, RTCStats>,
  transport: TransportStats
): TransportPairSnapshot | undefined => {
  if (!transport.selectedCandidatePairId) return undefined;
  const pair = report.get(transport.selectedCandidatePairId) as
    RTCIceCandidatePairStats | undefined;
  if (pair?.type !== "candidate-pair" || pair.state !== "succeeded") return undefined;
  const sampledAt = Math.floor(pair.timestamp);
  if (!Number.isSafeInteger(sampledAt) || sampledAt <= 0) return undefined;
  const local = report.get(pair.localCandidateId) as IceCandidateStats | undefined;
  const remote = report.get(pair.remoteCandidateId) as IceCandidateStats | undefined;
  const localType = local?.type === "local-candidate" ? local.candidateType : undefined;
  const remoteType = remote?.type === "remote-candidate" ? remote.candidateType : undefined;
  const relay = localType === "relay" || remoteType === "relay";
  if (!relay && !(isDirectCandidate(localType) && isDirectCandidate(remoteType))) return undefined;

  const protocol = localType === "relay" ? local?.relayProtocol : undefined;
  return {
    id: pair.id,
    timestamp: pair.timestamp,
    iceGeneration: transport.iceLocalUsernameFragment,
    pairChanges: transport.selectedCandidatePairChanges,
    route: relay ? "relay" : "direct",
    relayProtocol:
      protocol === "udp" || protocol === "tcp" || protocol === "tls" ? protocol : undefined,
    bytesSent: pair.bytesSent,
    bytesReceived: pair.bytesReceived,
  };
};

export const readTransportPair = (
  report: ReadonlyMap<string, RTCStats>
): TransportPairSnapshot | undefined => {
  let selected: TransportPairSnapshot | undefined;
  for (const stat of Array.from(report.values())) {
    if (stat.type !== "transport") continue;
    const pair = toSelectedPair(report, stat as TransportStats);
    if (!pair) continue;
    if (pair.relayProtocol) return pair;
    if (!selected || (pair.route === "relay" && selected.route === "direct")) selected = pair;
  }
  return selected;
};

const isByteCounter = (value: number | undefined): value is number =>
  value !== undefined && Number.isSafeInteger(value) && value >= 0;

const toBitrateWindow = (
  previous: TransportPairSnapshot | undefined,
  current: TransportPairSnapshot
): TransportBitrateWindow | undefined => {
  if (
    previous?.route !== "relay" ||
    previous.id !== current.id ||
    previous.relayProtocol !== current.relayProtocol ||
    previous.iceGeneration !== current.iceGeneration ||
    previous.pairChanges !== current.pairChanges
  ) {
    return undefined;
  }

  const durationMs = Math.round(current.timestamp - previous.timestamp);
  if (
    !Number.isSafeInteger(durationMs) ||
    durationMs < MIN_TRANSPORT_WINDOW_MS ||
    durationMs > MAX_TRANSPORT_WINDOW_MS ||
    !isByteCounter(previous.bytesSent) ||
    !isByteCounter(previous.bytesReceived) ||
    !isByteCounter(current.bytesSent) ||
    !isByteCounter(current.bytesReceived)
  ) {
    return undefined;
  }

  const bytesSent = current.bytesSent - previous.bytesSent;
  const bytesReceived = current.bytesReceived - previous.bytesReceived;
  return bytesSent < 0 || bytesReceived < 0 ? undefined : { durationMs, bytesSent, bytesReceived };
};

export const toTransportSample = (
  callId: string,
  current: TransportPairSnapshot,
  previous?: TransportPairSnapshot
): CallTransportSample => {
  const { route, relayProtocol } = current;
  const base = {
    type: "call_transport_sample",
    callId,
    sampledAt: Math.floor(current.timestamp),
  } as const;
  if (route === "direct") return { ...base, route };

  const window = toBitrateWindow(previous, current);
  return {
    ...base,
    route,
    ...(relayProtocol ? { relayProtocol } : {}),
    ...(window ? { window } : {}),
  };
};

const samplingByPeer = new WeakMap<RTCPeerConnection, TransportSampling>();

export const resetTransportSample = (pc: RTCPeerConnection): void => {
  samplingByPeer.delete(pc);
};

export const observeTransport = async (callId: string): Promise<void> => {
  const session = getSession(callId);
  if (!session) return;
  const { pc, role } = session;
  if (pc.connectionState !== "connected" || typeof pc.getStats !== "function") return;
  const sampling = samplingByPeer.get(pc) ?? { pending: false };
  if (sampling.pending) return;
  sampling.pending = true;
  samplingByPeer.set(pc, sampling);

  try {
    const report = await pc.getStats();
    if (getSession(callId)?.pc !== pc || samplingByPeer.get(pc) !== sampling) return;
    const pair = readTransportPair(report);
    const previous = sampling.previous;
    sampling.previous = pair;
    if (pair) sendToRoles([role], toTransportSample(callId, pair, previous));
  } catch {
    sampling.previous = undefined;
  } finally {
    sampling.pending = false;
  }
};
