import { currentVideoTransceiver, isSendingVideo, sendVideoTrack } from "./peerConnection.helpers";
import { getSession } from "./webrtc.helpers";
import type { CallSession } from "./webrtc.types";

// Acquisition and recovery can leave a live local camera on a slot that has not been negotiated.
export const negotiateCamera = async (
  callId: string,
  session: CallSession,
  track: MediaStreamTrack,
  stream: MediaStream,
  negotiate: (callId: string) => Promise<void>
): Promise<void> => {
  if (
    !track.enabled ||
    track.readyState !== "live" ||
    (session.screenStream && !session.screenSharingSeparate)
  )
    return;
  const slot = currentVideoTransceiver(session);
  session.videoTransceiver = slot;
  if (slot?.sender.track === track && isSendingVideo(slot)) return;
  const needsOffer = await sendVideoTrack(session, track, stream);
  if (needsOffer && getSession(callId) === session && session.cameraTrack === track)
    await negotiate(callId);
};
