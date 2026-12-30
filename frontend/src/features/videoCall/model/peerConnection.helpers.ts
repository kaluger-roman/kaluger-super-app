import type { AddressedSignal } from "./call.types";
import { getCallTransport } from "./transport.helpers";
import type { CallSession } from "./webrtc.types";

// Candidates of an offer we ignored are expected to fail; any other failure is worth a log.
export const addIceCandidateSafely = async (
  session: CallSession,
  candidate: RTCIceCandidateInit
): Promise<void> => {
  try {
    await session.pc.addIceCandidate(candidate);
  } catch (error) {
    if (!session.ignoreOffer) console.error("Failed to apply ICE candidate:", error);
  }
};

const flushPendingIce = async (session: CallSession): Promise<void> => {
  const pending = session.pendingIce;
  session.pendingIce = [];
  for (const candidate of pending) {
    await addIceCandidateSafely(session, candidate);
  }
};

export const markRemoteDescriptionSet = async (session: CallSession): Promise<void> => {
  session.remoteDescriptionSet = true;
  await flushPendingIce(session);
};

const videoMids = (sdp: string | undefined): string[] =>
  (sdp ?? "")
    .split(/\r?\n(?=m=)/)
    .filter((section) => section.startsWith("m=video "))
    .flatMap((section) => {
      const match = section.match(/^a=mid:([^\r\n]+)\r?$/m);
      return match ? [match[1]] : [];
    });

const isLiveVideoTransceiver = (
  pc: RTCPeerConnection,
  slot: RTCRtpTransceiver | null
): slot is RTCRtpTransceiver =>
  slot !== null &&
  slot.direction !== "stopped" &&
  slot.currentDirection !== "stopped" &&
  pc.getTransceivers().includes(slot);

const findVideoSlot = (pc: RTCPeerConnection, index: number): RTCRtpTransceiver | null => {
  const slots = pc
    .getTransceivers()
    .filter(
      (slot) =>
        slot.direction !== "stopped" &&
        slot.currentDirection !== "stopped" &&
        (slot.receiver.track?.kind === "video" || slot.sender.track?.kind === "video")
    );
  // Transceiver creation order can differ from SDP order after implicit rollback.
  const mids = videoMids(pc.remoteDescription?.sdp ?? pc.localDescription?.sdp);
  if (mids.length) return slots.find((slot) => slot.mid === mids[index]) ?? null;
  const negotiated = slots.filter((slot) => typeof slot.mid === "string");
  return (negotiated.length ? negotiated : slots)[index] ?? null;
};

export const findVideoTransceiver = (pc: RTCPeerConnection): RTCRtpTransceiver | null =>
  findVideoSlot(pc, 0);

// Both ends reserve the same m-line order, including audio-only calls.
export const findScreenTransceiver = (pc: RTCPeerConnection): RTCRtpTransceiver | null =>
  findVideoSlot(pc, 1);

export const currentVideoTransceiver = (
  session: CallSession,
  screen = false
): RTCRtpTransceiver | null => {
  const selected = screen ? session.screenTransceiver : session.videoTransceiver;
  if (isLiveVideoTransceiver(session.pc, selected)) return selected;
  const other = screen ? session.videoTransceiver : session.screenTransceiver;
  const found = findVideoSlot(session.pc, screen ? 1 : 0);
  return found !== other ? found : null;
};

const localVideoTrack = (session: CallSession, screen: boolean): MediaStreamTrack | null => {
  const display = session.screenStream?.getVideoTracks()[0] ?? null;
  if (screen) return session.screenSharingSeparate ? display : null;
  return session.screenSharingSeparate ? session.cameraTrack : (display ?? session.cameraTrack);
};

// Without a video m-line in the first offer the answering side's camera could never be sent.
export const ensureVideoTransceivers = (session: CallSession): void => {
  session.videoTransceiver =
    currentVideoTransceiver(session) ??
    session.pc.addTransceiver("video", { direction: "recvonly" });
  session.screenTransceiver =
    currentVideoTransceiver(session, true) ??
    session.pc.addTransceiver("video", { direction: "recvonly" });
};

const syncVideoSlot = async (session: CallSession, screen: boolean): Promise<void> => {
  const pc = session.pc;
  const slot = screen ? session.screenTransceiver : session.videoTransceiver;
  if (!isLiveVideoTransceiver(pc, slot)) return;
  // Capture can stop or device recovery can replace the camera while replaceTrack awaits.
  for (;;) {
    const track = localVideoTrack(session, screen);
    try {
      if (slot.sender.track !== track) await slot.sender.replaceTrack(track);
    } catch (error) {
      const selected = screen ? session.screenTransceiver : session.videoTransceiver;
      if (session.pc !== pc || selected !== slot || !isLiveVideoTransceiver(pc, slot)) return;
      throw error;
    }
    const selected = screen ? session.screenTransceiver : session.videoTransceiver;
    if (session.pc !== pc || selected !== slot || !isLiveVideoTransceiver(pc, slot)) return;
    if (localVideoTrack(session, screen) !== track) continue;
    if (track) slot.direction = "sendrecv";
    return;
  }
};

const retireUnassociatedSlots = (
  session: CallSession,
  slots: Array<RTCRtpTransceiver | null>
): void => {
  for (const slot of slots) {
    if (
      isLiveVideoTransceiver(session.pc, slot) &&
      slot.mid === null &&
      slot !== session.videoTransceiver &&
      slot !== session.screenTransceiver
    )
      slot.stop();
  }
};

// Keep the original reservations alive until the remote offer is committed by an answer.
// Rollback removes transceivers created by setRemoteDescription (JSEP section 5.7).
export const rememberAnswerVideoSlots = (session: CallSession): void => {
  session.answerVideoSlots = {
    camera: session.videoTransceiver,
    screen: session.screenTransceiver,
  };
};

export const adoptAnswerVideoSlots = async (session: CallSession): Promise<void> => {
  const pc = session.pc;
  session.videoTransceiver = findVideoTransceiver(pc);
  session.screenTransceiver = findScreenTransceiver(pc);
  await syncVideoSlot(session, false);
  if (session.pc === pc) await syncVideoSlot(session, true);
};

export const commitAnswerVideoSlots = (session: CallSession): void => {
  const previous = session.answerVideoSlots;
  session.answerVideoSlots = null;
  if (previous) retireUnassociatedSlots(session, [previous.camera, previous.screen]);
};

export const restoreAnswerVideoSlots = async (session: CallSession): Promise<void> => {
  const previous = session.answerVideoSlots;
  if (!previous) return;
  const pc = session.pc;
  const adopted = [session.videoTransceiver, session.screenTransceiver];
  session.videoTransceiver = isLiveVideoTransceiver(pc, previous.camera) ? previous.camera : null;
  session.screenTransceiver = isLiveVideoTransceiver(pc, previous.screen) ? previous.screen : null;
  session.videoTransceiver = currentVideoTransceiver(session);
  session.screenTransceiver = currentVideoTransceiver(session, true);
  if (previous.screen || session.screenSharingSeparate) ensureVideoTransceivers(session);
  else if (!session.videoTransceiver && (previous.camera || localVideoTrack(session, false)))
    session.videoTransceiver = pc.addTransceiver("video", { direction: "recvonly" });
  try {
    await syncVideoSlot(session, false);
    if (session.pc !== pc) return;
    await syncVideoSlot(session, true);
    if (session.pc === pc) retireUnassociatedSlots(session, adopted);
  } finally {
    if (session.pc === pc && session.answerVideoSlots === previous) session.answerVideoSlots = null;
  }
};

export const isSendingVideo = (slot: RTCRtpTransceiver | null): boolean =>
  slot?.currentDirection === "sendrecv" || slot?.currentDirection === "sendonly";

const requestsVideoDirection = (slot: RTCRtpTransceiver | null, track: MediaStreamTrack): boolean =>
  slot?.sender.track === track &&
  (slot.direction === "sendrecv" || slot.direction === "sendonly") &&
  !isSendingVideo(slot);

export const startingScreenForOffer = (session: CallSession): MediaStream | null => {
  const { screenStream, screenTransceiver: slot } = session;
  const screenTrack = screenStream?.getVideoTracks()[0];
  return session.screenSharingSeparate && screenTrack && requestsVideoDirection(slot, screenTrack)
    ? screenStream
    : null;
};

export const startingCameraForOffer = (session: CallSession): boolean =>
  session.cameraTrack?.enabled === true &&
  requestsVideoDirection(session.videoTransceiver, session.cameraTrack);

export const cameraIsSending = (session: CallSession): boolean => {
  const slot = currentVideoTransceiver(session);
  return (
    session.cameraTrack?.enabled === true &&
    slot?.sender.track === session.cameraTrack &&
    isSendingVideo(slot)
  );
};

// Keep the acquired camera available for another user toggle when its direction was refused.
export const disableUnnegotiatedCamera = (
  session: CallSession,
  startingCamera: boolean
): boolean => {
  const track = session.cameraTrack;
  if (
    !startingCamera ||
    !track?.enabled ||
    isSendingVideo(session.videoTransceiver) ||
    (session.screenStream && !session.screenSharingSeparate)
  )
    return false;
  track.enabled = false;
  return true;
};

// A working ICE connection can outlive either participant's signaling socket.
// Resend the exact pending video negotiation once signaling resumes instead of generating
// a second offer while the first one still owns the signaling state.
export const pendingVideoOfferToResend = (
  session: CallSession,
  callId: string
): AddressedSignal | null => {
  const { pc, lastOffer } = session;
  const description = pc.localDescription;
  const pendingVideo =
    lastOffer?.startingScreen ||
    lastOffer?.startingCamera ||
    [false, true].some((screen) => {
      const track = localVideoTrack(session, screen);
      const slot = screen ? session.screenTransceiver : session.videoTransceiver;
      return !!track?.enabled && !isSendingVideo(slot);
    });
  const transport = getCallTransport(session.role);
  if (
    !transport ||
    !lastOffer ||
    !pendingVideo ||
    session.applyingAnswer ||
    session.rollingBackOffer ||
    pc.connectionState !== "connected" ||
    pc.signalingState !== "have-local-offer" ||
    description?.type !== "offer"
  )
    return null;
  lastOffer.transport = transport;
  return {
    role: session.role,
    message: {
      type: "webrtc_offer",
      callId,
      offerId: lastOffer.id,
      sdp: { type: description.type, sdp: description.sdp },
    },
  };
};

// Returns true when the transceiver started sending and the session must renegotiate.
export const sendVideoTrack = async (
  session: CallSession,
  track: MediaStreamTrack,
  stream: MediaStream,
  separateScreen = false
): Promise<boolean> => {
  if (separateScreen) ensureVideoTransceivers(session);
  const transceiver = currentVideoTransceiver(session, separateScreen);
  if (!transceiver) {
    // A rejected m-line is recycled by the next offer. Do not reuse its stopped sender,
    // or let addTrack pick the still-active screen reservation.
    const replacement = session.pc.addTransceiver(track, {
      direction: "sendrecv",
      streams: [stream],
    });
    if (separateScreen) session.screenTransceiver = replacement;
    else session.videoTransceiver = replacement;
    return true;
  }
  if (!separateScreen) session.videoTransceiver = transceiver;
  else session.screenTransceiver = transceiver;
  const pc = session.pc;
  const selectedSlot = () =>
    separateScreen ? session.screenTransceiver : session.videoTransceiver;
  try {
    await transceiver.sender.replaceTrack(track);
  } catch (error) {
    if (
      session.pc === pc &&
      selectedSlot() === transceiver &&
      isLiveVideoTransceiver(pc, transceiver)
    )
      throw error;
  }
  if (session.pc !== pc) return false;
  if (selectedSlot() !== transceiver || !isLiveVideoTransceiver(pc, transceiver)) {
    return sendVideoTrack(session, track, stream, separateScreen);
  }
  transceiver.direction = "sendrecv";
  // A failed renegotiation leaves direction "sendrecv" while the negotiated one is still
  // "recvonly", so the decision must follow currentDirection.
  return !isSendingVideo(transceiver);
};
