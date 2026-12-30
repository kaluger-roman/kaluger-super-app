import type { CallMediaState } from "../videoCall.types";
import { currentVideoTransceiver, sendVideoTrack } from "./peerConnection.helpers";
import { getDisplayMediaSafe, getSession } from "./webrtc.helpers";
import type { CallSession, ScreenSelection } from "./webrtc.types";

export const pickScreen = async (callId: string): Promise<ScreenSelection | null> => {
  const session = getSession(callId);
  if (!session?.localStream || session.screenStream) return null;
  const stream = await getDisplayMediaSafe();
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState === "ended" || getSession(callId) !== session) {
    stream.getTracks().forEach((item) => item.stop());
    return null;
  }
  return { callId, stream, track, session };
};

export const releaseScreen = async (session: CallSession): Promise<void> => {
  const separate = session.screenSharingSeparate;
  session.screenStream?.getTracks().forEach((track) => track.stop());
  session.screenStream = null;
  session.screenSharingSeparate = false;
  const pc = session.pc;
  const sender = currentVideoTransceiver(session, separate)?.sender;
  try {
    await sender?.replaceTrack(separate ? null : session.cameraTrack);
  } catch (error) {
    if (session.pc === pc) throw error;
  }
};

export const attachScreen = async (
  { callId, stream, track, session }: ScreenSelection,
  separate: boolean,
  ended: (stream: MediaStream) => void,
  negotiate: (callId: string) => Promise<void>
) => {
  session.screenStream = stream;
  session.screenSharingSeparate = separate;
  let stopped = false;
  track.addEventListener("ended", () => {
    stopped = true;
    ended(stream);
  });
  try {
    const offer = await sendVideoTrack(session, track, stream, separate);
    if (offer && !stopped && getSession(callId) === session) await negotiate(callId);
  } catch (error) {
    await releaseScreen(session);
    throw error;
  }
  if (stopped || track.readyState === "ended" || getSession(callId) !== session) {
    await releaseScreen(session);
    return null;
  }
  return { stream, separate };
};

export const stoppedScreenMedia = (media: CallMediaState): CallMediaState => {
  const stopped = { ...media, screenSharing: false, screenSharingSeparate: false };
  delete stopped.screenSuspended;
  return stopped;
};
