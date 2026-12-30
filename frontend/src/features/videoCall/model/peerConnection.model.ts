import { createEffect, createEvent } from "effector";

import type { IcePayload, LocalMediaParams, LocalMediaReady, SdpPayload } from "./call.types";
import * as callTransportModel from "./callTransport.model";
import { acquireLocalMedia, getCameraTrack, mediaStateOf } from "./negotiation.helpers";
import {
  addIceCandidateSafely,
  adoptAnswerVideoSlots,
  ensureVideoTransceiver,
  findVideoTransceiver,
  isSendingVideo,
  markRemoteDescriptionSet,
  screenOfferToResend,
  startingScreenForOffer,
} from "./peerConnection.helpers";
import { attachPeerConnection, wirePeerConnection } from "./peerSession.helpers";
import * as peerSessionModel from "./peerSession.model";
import { getCallTransport } from "./transport.helpers";
import { getSession } from "./webrtc.helpers";

export const screenNegotiationFailed = createEvent<MediaStream>();

export const addLocalMediaFx = createEffect(
  async (params: LocalMediaParams): Promise<LocalMediaReady | null> => {
    const { callId, role } = params;
    attachPeerConnection(
      params,
      wirePeerConnection(
        callId,
        role,
        peerSessionModel.remoteTrackAdded,
        peerSessionModel.remoteScreenReceived
      )
    );
    if (getSession(callId)?.localStream) return null;
    const { stream, cameraOn } = await acquireLocalMedia();
    // The connection may have been rebuilt meanwhile: the tracks go to the current one.
    const session = getSession(callId);
    if (!session || session.localStream) {
      stream.getTracks().forEach((track) => track.stop());
      return null;
    }
    session.localStream = stream;
    session.cameraTrack = getCameraTrack(stream);
    stream.getTracks().forEach((track) => session.pc.addTrack(track, stream));
    session.videoTransceiver = findVideoTransceiver(session.pc);
    // Only the side actually making the first offer reserves the video m-lines.
    // A reloaded caller can be the answerer of the rebuilt connection.
    return {
      media: mediaStateOf(stream, cameraOn),
      localStream: stream,
      remoteStream: session.remoteStream,
    };
  }
);

export const sendOfferFx = createEffect(async (callId: string): Promise<void> => {
  const session = getSession(callId);
  if (!session) return;
  const { pc } = session;
  // An implicit setLocalDescription during an answer would apply our own answer
  // and swallow the peer's offer; renegotiate once the answer has gone out. An offer still being
  // made has not left "stable" yet: a second one now would reach the peer as two offers.
  if (
    session.answeringOffer ||
    session.applyingAnswer ||
    session.makingOffer ||
    pc.signalingState !== "stable"
  ) {
    session.offerPending = true;
    return;
  }
  session.makingOffer = true;
  const { iceRestartRequested, remoteDescriptionSet } = session;
  // Only an offer requesting its installed display track can own rollback of that capture.
  const startingScreen = startingScreenForOffer(session);
  try {
    // Implicit setLocalDescription builds the offer in the current signaling state,
    // so a glaring remote offer can't slip in between createOffer and applying it.
    await pc.setLocalDescription();
    const offer = pc.localDescription;
    // A rebuild closed this connection meanwhile; the new one makes its own offer.
    if (session.pc !== pc || offer?.type !== "offer") return;
    if (iceRestartRequested) session.iceRestartRequested = false;
    const offerId = crypto.randomUUID();
    session.lastOffer = {
      id: offerId,
      transport: getCallTransport(session.role),
      restoresMedia: iceRestartRequested || !remoteDescriptionSet,
      startingScreen,
    };
    callTransportModel.signalQueued({
      role: session.role,
      message: { type: "webrtc_offer", callId, offerId, sdp: { type: offer.type, sdp: offer.sdp } },
    });
  } catch (error) {
    if (session.pc === pc) {
      if (startingScreen) screenNegotiationFailed(startingScreen);
      throw error;
    }
  } finally {
    // The flag of a rebuilt connection belongs to its own offer.
    if (session.pc === pc) session.makingOffer = false;
  }
});

export const sendAnswerFx = createEffect(
  async ({ callId, sdp, offerId }: SdpPayload): Promise<void> => {
    const session = getSession(callId);
    if (!session) return;

    const { pc } = session;
    const offerCollides = session.makingOffer || pc.signalingState !== "stable";
    // Perfect negotiation: the impolite side ignores a colliding offer and its candidates.
    session.ignoreOffer = offerCollides && !session.polite;
    if (session.ignoreOffer) return;
    // The local changes displaced by glare still need negotiation if the answer fails.
    if (offerCollides) session.offerPending = true;

    const answeringOffer = Symbol();
    session.answeringOffer = answeringOffer;
    session.lastOffer = null;
    try {
      // setRemoteDescription rolls back our pending offer implicitly; an explicit rollback
      // throws while createOffer is still running and signalingState is "stable".
      await pc.setRemoteDescription(sdp);
      if (session.answeringOffer !== answeringOffer) return;
      const rejectedScreen = await adoptAnswerVideoSlots(session);
      if (session.answeringOffer !== answeringOffer) return;
      if (rejectedScreen) screenNegotiationFailed(rejectedScreen);
      await markRemoteDescriptionSet(session);
      if (session.answeringOffer !== answeringOffer) return;
      const answer = await pc.createAnswer();
      if (session.answeringOffer !== answeringOffer) return;
      await pc.setLocalDescription(answer);
      if (session.answeringOffer !== answeringOffer) return;
      callTransportModel.signalQueued({
        role: session.role,
        message: {
          type: "webrtc_answer",
          callId,
          sdp: answer,
          ...(offerId === undefined ? {} : { offerId }),
        },
      });
    } catch (error) {
      if (session.answeringOffer === answeringOffer) throw error;
      return;
    } finally {
      if (session.answeringOffer === answeringOffer) session.answeringOffer = null;
    }
    if (session.offerPending) {
      session.offerPending = false;
      await sendOfferFx(callId);
    }
  }
);

export const applyAnswerFx = createEffect(
  async ({ callId, sdp, offerId }: SdpPayload): Promise<void> => {
    const session = getSession(callId);
    if (
      !session ||
      session.applyingAnswer ||
      (offerId !== undefined && session.lastOffer?.id !== offerId)
    ) {
      return;
    }
    const { pc } = session;
    const startingScreen = session.lastOffer?.startingScreen;
    session.applyingAnswer = true;
    try {
      await pc.setRemoteDescription(sdp);
      if (session.pc !== pc) return;
      await markRemoteDescriptionSet(session);
      if (session.pc !== pc) return;
      session.lastOffer = null;
      if (startingScreen && !isSendingVideo(session.screenTransceiver)) {
        screenNegotiationFailed(startingScreen);
      }
    } catch (error) {
      if (session.pc === pc) {
        if (startingScreen) screenNegotiationFailed(startingScreen);
        throw error;
      }
      return;
    } finally {
      if (session.pc === pc) session.applyingAnswer = false;
    }
    if (session.offerPending) {
      session.offerPending = false;
      await sendOfferFx(callId);
    }
  }
);

export const resendStartingScreenOfferFx = createEffect((callId: string) => {
  const session = getSession(callId);
  const signal = session ? screenOfferToResend(session, callId) : null;
  if (signal) callTransportModel.signalQueued(signal);
});

export const applyIceFx = createEffect(async ({ callId, candidate }: IcePayload): Promise<void> => {
  const session = getSession(callId);
  if (!session) return;
  if (!session.remoteDescriptionSet) {
    session.pendingIce.push(candidate);
    return;
  }
  await addIceCandidateSafely(session, candidate);
});

// The side that makes the first offer of a connection: the caller once the call is accepted, or a
// callee that had no connection yet when the peer restarted its own.
export const sendFirstOfferFx = createEffect(async (params: LocalMediaParams): Promise<void> => {
  await addLocalMediaFx(params);
  const session = getSession(params.callId);
  if (!session) return;
  ensureVideoTransceiver(session);
  await sendOfferFx(params.callId);
});
