import type { TurnRelayProtocol } from "./signaling.types";

export type TransportStats = RTCTransportStats & {
  iceLocalUsernameFragment?: string;
  selectedCandidatePairChanges?: number;
};

export type IceCandidateStats = {
  type: "local-candidate" | "remote-candidate";
  candidateType?: RTCIceCandidateType;
  relayProtocol?: TurnRelayProtocol;
};

export type TransportPairSnapshot = {
  id: string;
  timestamp: number;
  iceGeneration?: string;
  pairChanges?: number;
  route: "direct" | "relay";
  relayProtocol?: TurnRelayProtocol;
  bytesSent?: number;
  bytesReceived?: number;
};

export type TransportSampling = {
  previous?: TransportPairSnapshot;
  pending: boolean;
};
