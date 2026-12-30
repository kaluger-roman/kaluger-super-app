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

const findVideoSlot = (pc: RTCPeerConnection, index: number): RTCRtpTransceiver | null => {
  const slots = pc
    .getTransceivers()
    .filter(
      (slot) =>
        slot.direction !== "stopped" &&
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

// On glare, a polite side can have local reservations which were never associated
// with the accepted offer. Retire those slots before making another offer, preserving
// the current capture on the accepted sender rather than introducing a third m-line.
export const adoptAnswerVideoSlots = async (session: CallSession): Promise<MediaStream | null> => {
  const { pc, videoTransceiver: previousCamera, screenTransceiver: previousScreen } = session;
  const camera = findVideoTransceiver(pc);
  const screen = findScreenTransceiver(pc);
  session.videoTransceiver = camera;
  session.screenTransceiver = screen;
  const activeScreen = session.screenSharingSeparate ? session.screenStream : null;
  const previous = [previousCamera, previousScreen];
  const negotiated = [camera, screen];
  for (let index = 0; index < previous.length; index += 1) {
    const slot = previous[index];
    const adopted = negotiated[index];
    if (!slot || slot === adopted || slot.mid !== null || slot.direction === "stopped") continue;
    const track =
      index === 0
        ? session.screenSharingSeparate
          ? session.cameraTrack
          : (session.screenStream?.getVideoTracks()[0] ?? session.cameraTrack)
        : activeScreen?.getVideoTracks()[0];
    if (adopted && track) {
      await adopted.sender.replaceTrack(track);
      if (session.pc !== pc) return null;
      if (index === 1 && session.screenStream !== activeScreen) {
        await adopted.sender.replaceTrack(null);
      } else {
        adopted.direction = "sendrecv";
      }
    }
    slot.stop();
  }
  return !screen ? activeScreen : null;
};

// Without a video m-line in the first offer the answering side's camera could never be sent.
export const ensureVideoTransceiver = (session: CallSession): void => {
  session.videoTransceiver ??=
    findVideoTransceiver(session.pc) ??
    session.pc.addTransceiver("video", { direction: "recvonly" });
  session.screenTransceiver ??=
    findScreenTransceiver(session.pc) ??
    session.pc.addTransceiver("video", { direction: "recvonly" });
};

export const isSendingVideo = (slot: RTCRtpTransceiver | null): boolean =>
  slot?.currentDirection === "sendrecv" || slot?.currentDirection === "sendonly";

export const startingScreenForOffer = (session: CallSession): MediaStream | null => {
  const { screenStream, screenTransceiver: slot } = session;
  const screenTrack = screenStream?.getVideoTracks()[0];
  return session.screenSharingSeparate &&
    screenTrack &&
    slot?.sender.track === screenTrack &&
    (slot.direction === "sendrecv" || slot.direction === "sendonly") &&
    !isSendingVideo(slot)
    ? screenStream
    : null;
};

// A working ICE connection can outlive either participant's signaling socket.
// Resend the exact pending screen offer once signaling resumes instead of generating
// a second offer while the first one still owns the signaling state.
export const screenOfferToResend = (
  session: CallSession,
  callId: string
): AddressedSignal | null => {
  const { pc, lastOffer } = session;
  const description = pc.localDescription;
  const hasPendingScreen =
    lastOffer?.startingScreen ||
    (session.screenSharingSeparate && !isSendingVideo(session.screenTransceiver));
  const transport = getCallTransport(session.role);
  if (
    !transport ||
    !lastOffer ||
    !hasPendingScreen ||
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
  if (separateScreen) ensureVideoTransceiver(session);
  const transceiver = separateScreen
    ? session.screenTransceiver
    : (session.videoTransceiver ?? findVideoTransceiver(session.pc));
  if (!transceiver) {
    const sender = session.pc.addTrack(track, stream);
    session.videoTransceiver =
      session.pc.getTransceivers().find((candidate) => candidate.sender === sender) ?? null;
    return true;
  }
  if (!separateScreen) session.videoTransceiver = transceiver;
  const pc = session.pc;
  const selectedSlot = () =>
    separateScreen ? session.screenTransceiver : session.videoTransceiver;
  try {
    await transceiver.sender.replaceTrack(track);
  } catch (error) {
    if (session.pc === pc && selectedSlot() === transceiver) throw error;
  }
  if (session.pc !== pc) return false;
  if (selectedSlot() !== transceiver) {
    if (!selectedSlot()) throw new Error("The video m-line was not negotiated");
    return sendVideoTrack(session, track, stream, separateScreen);
  }
  transceiver.direction = "sendrecv";
  // A failed renegotiation leaves direction "sendrecv" while the negotiated one is still
  // "recvonly", so the decision must follow currentDirection.
  return !isSendingVideo(transceiver);
};
