import type { CallMediaState } from "../videoCall.types";
import type {
  PictureInPictureActionRequest,
  PictureInPictureCommand,
} from "./callPictureInPictureState.types";

export const resolvePictureInPictureAction = (
  request: PictureInPictureActionRequest,
  media: CallMediaState
): PictureInPictureCommand | null => {
  if (!("targetActive" in request) || request.targetActive === undefined) return request.action;
  const selected = request.action === "mic" ? media.micOn : media.cameraOn;
  if (request.targetActive !== selected) return request.action;
  if (!request.targetActive) return null;
  return request.action === "mic" ? "recoverMic" : "recoverCamera";
};
