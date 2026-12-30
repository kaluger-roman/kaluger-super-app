import type { LocalMediaParams } from "./call.types";
import { resetTransportSample } from "./callTransportStats.helpers";
import { buildRtcConfiguration } from "./iceConfig.helpers";
import type {
  FirstOfferSource,
  HealthChange,
  IceConfigUpdate,
  IceRestartParams,
  MediaHealth,
  PeerStateChange,
  RebuildDone,
} from "./mediaRecovery.types";
import { getCallTransport } from "./transport.helpers";
import { getSession } from "./webrtc.helpers";

const toMediaHealth = (state: string): MediaHealth => {
  if (state === "connected" || state === "completed") return "up";
  if (state === "disconnected") return "unstable";
  if (state === "failed") return "down";
  return "other";
};

export const toConnectionHealth = ({ callId, state }: PeerStateChange): HealthChange => ({
  callId,
  health: toMediaHealth(state),
});

// Failed ICE fails the connection too: the failure counts once, from the connection state, or
// it would restart ICE twice and send two offers.
export const toIceHealth = ({ callId, state }: PeerStateChange): HealthChange => ({
  callId,
  health: state === "failed" ? "other" : toMediaHealth(state),
});

// Only the caller (the impolite side) restarts ICE, so two restart offers never collide.
// Resolves with true when a restart offer is due.
export const restartIce = async ({
  callId,
  force,
  preserveSentOffer,
}: IceRestartParams): Promise<boolean> => {
  const session = getSession(callId);
  // Before the own media is in, the first offer is still to come: there is nothing to restart.
  if (!session?.localStream || session.polite || session.rollingBackOffer) return false;
  const { pc } = session;
  if (!force && pc.connectionState === "connected") return false;
  const { lastOffer, makingOffer, applyingAnswer, remoteDescriptionSet, iceRestartRequested } =
    session;
  const hasLocalOffer = pc.signalingState === "have-local-offer";
  const sentOnCurrentSocket =
    hasLocalOffer && lastOffer?.transport && lastOffer.transport === getCallTransport(session.role);
  const keepOffer =
    preserveSentOffer && (makingOffer || (sentOnCurrentSocket && pc.connectionState !== "failed"));
  if (applyingAnswer || keepOffer) {
    // The first offer and an ICE restart can restore media themselves. After an ordinary
    // offer, send the requested ICE restart once its answer makes signaling stable again.
    if (
      iceRestartRequested ||
      !remoteDescriptionSet ||
      (!makingOffer && lastOffer?.restoresMedia)
    ) {
      return false;
    }
  } else if (hasLocalOffer) {
    session.lastOffer = null;
    session.rollingBackOffer = true;
    try {
      await pc.setLocalDescription({ type: "rollback" });
    } catch (error) {
      if (session.pc === pc) throw error;
    } finally {
      if (session.pc === pc) session.rollingBackOffer = false;
    }
    // A rebuilt connection makes its own offer.
    if (session.pc !== pc) return false;
  }
  pc.restartIce();
  resetTransportSample(pc);
  session.iceRestartRequested = true;
  return true;
};

export const onPeerReturned = (callId: string): IceRestartParams => {
  const session = getSession(callId);
  // The server may have received this offer while the peer had no socket to receive it.
  if (session?.lastOffer && session.pc.connectionState !== "connected") {
    session.lastOffer.transport = undefined;
  }
  return { callId, force: false };
};

export const updateIceConfig = ({ callId, iceServers }: IceConfigUpdate): void => {
  const session = getSession(callId);
  if (!session || iceServers.length === 0) return;
  const config = buildRtcConfiguration(iceServers);
  session.config = config;
  session.pc.setConfiguration(config);
};

// The callee is the polite side, also when it makes the offer.
export const toFirstOfferParams = (
  { phase, role, iceServers, incoming }: FirstOfferSource,
  { params: callId, result }: RebuildDone
): LocalMediaParams | null =>
  result === null && phase === "connecting" && role
    ? { callId, role, iceServers, polite: incoming !== null }
    : null;
