import { createEffect } from "effector";

import type { OfferParams, SdpPayload } from "./call.types";
import * as callTransportModel from "./callTransport.model";
import {
  adoptAnswerVideoSlots,
  cameraIsSending,
  commitAnswerVideoSlots,
  currentVideoTransceiver,
  markRemoteDescriptionSet,
  rememberAnswerVideoSlots,
} from "./peerConnection.helpers";
import * as peerConnectionModel from "./peerConnection.model";
import { getSession } from "./webrtc.helpers";
import type { CallSession } from "./webrtc.types";

const sendAnswer = (session: CallSession, { callId, sdp, offerId }: SdpPayload): void => {
  callTransportModel.signalQueued({
    role: session.role,
    message: {
      type: "webrtc_answer",
      callId,
      sdp,
      ...(offerId === undefined ? {} : { offerId }),
    },
  });
};

export const sendAnswerFx = createEffect<OfferParams, void>(async (offer) => {
  const { callId, sdp, offerId } = offer;
  const session = getSession(callId);
  if (!session || session.answeringOffer !== offer) return;
  const { pc } = session;
  const current = () =>
    getSession(callId) === session && session.pc === pc && session.answeringOffer === offer;
  try {
    const offerCollides = session.makingOffer || pc.signalingState !== "stable";
    // Perfect negotiation: the impolite side ignores a colliding offer and its candidates.
    session.ignoreOffer = offerCollides && !session.polite;
    if (session.ignoreOffer) return;
    if (offerCollides) session.offerPending = true;
    session.lastOffer = null;
    session.lastAnswer = null;
    rememberAnswerVideoSlots(session);
    // On glare setRemoteDescription implicitly rolls back our pending local offer.
    await pc.setRemoteDescription(sdp);
    if (!current()) return;
    await adoptAnswerVideoSlots(session);
    if (!current()) return;
    await markRemoteDescriptionSet(session);
    if (!current()) return;
    const answer = await pc.createAnswer();
    if (!current()) return;
    await pc.setLocalDescription(answer);
    if (!current()) return;
    commitAnswerVideoSlots(session);
    if (
      session.screenSharingSeparate &&
      session.screenStream &&
      !currentVideoTransceiver(session, true)
    )
      peerConnectionModel.screenNegotiationFailed(session.screenStream);
    if (cameraIsSending(session)) peerConnectionModel.cameraNegotiationSucceeded(callId);
    if (offerId !== undefined) {
      session.lastAnswer = { offerId, sdp: answer };
      session.retiredIncomingOfferIds.add(offerId);
    }
    sendAnswer(session, { callId, sdp: answer, offerId });
  } catch (error) {
    if (current()) throw error;
  } finally {
    if (current()) session.answeringOffer = null;
  }
});

export const receiveOfferFx = createEffect<OfferParams, void>(async (offer) => {
  const { callId, offerId, role, iceServers } = offer;
  const existing = getSession(callId);
  if (existing) {
    if (offerId !== undefined && existing.lastAnswer?.offerId === offerId) {
      sendAnswer(existing, { callId, offerId, sdp: existing.lastAnswer.sdp });
      return;
    }
    if (
      offerId !== undefined &&
      (existing.answeringOffer?.offerId === offerId ||
        existing.queuedIncomingOffer?.offerId === offerId ||
        existing.retiredIncomingOfferIds.has(offerId))
    )
      return;
    // A newer offer supersedes one still waiting for local media. Once an offer has been
    // applied, finish its answer or rollback before mutating the connection for the next one.
    if (existing.answerVideoSlots && (existing.answeringOffer || existing.rollingBackOffer)) {
      if (existing.queuedIncomingOffer?.offerId !== undefined)
        existing.retiredIncomingOfferIds.add(existing.queuedIncomingOffer.offerId);
      existing.queuedIncomingOffer = offer;
      return;
    }
    if (existing.answeringOffer?.offerId !== undefined)
      existing.retiredIncomingOfferIds.add(existing.answeringOffer.offerId);
  }
  const media = peerConnectionModel.addLocalMediaFx({ callId, role, iceServers, polite: true });
  const session = getSession(callId);
  if (!session) {
    await media;
    return;
  }
  const pc = session.pc;
  session.answeringOffer = offer;
  try {
    await media;
    if (getSession(callId) === session && session.pc === pc && session.answeringOffer === offer)
      await sendAnswerFx(offer);
  } finally {
    if (session.pc === pc && session.answeringOffer === offer) session.answeringOffer = null;
  }
  if (getSession(callId) === session && session.pc === pc) await continueNegotiationFx(callId);
});

export const continueNegotiationFx = createEffect<string, void>(async (callId) => {
  const session = getSession(callId);
  if (!session || session.answeringOffer || session.rollingBackOffer) return;
  if (session.queuedIncomingOffer) {
    const queued = session.queuedIncomingOffer;
    session.queuedIncomingOffer = null;
    await receiveOfferFx(queued);
  } else if (session.offerPending && session.pc.signalingState === "stable") {
    session.offerPending = false;
    await peerConnectionModel.sendOfferFx(callId);
  }
});
