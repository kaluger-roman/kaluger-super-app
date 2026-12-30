import type { FC } from "react";
import { useRef } from "react";

import { useUnit } from "effector-react";

import { isContinueCallShown } from "./VideoTile.helpers";
import {
  useCallVideoPlayback,
  usePeerVideoRegistration,
  useStageGeometry,
  useZoomGestures,
  useZoomTransform,
} from "./VideoTile.hooks";
import * as Styled from "./VideoTile.styled";
import type { VideoFit, VideoLayout } from "./VideoTile.types";
import {
  callFullscreenModel,
  callPictureInPictureLifecycleModel,
  callPictureInPictureMediaModel,
  callZoomModel,
  peerAudioModel,
  peerViewModel,
} from "../../model";
import { shouldMirrorCamera } from "../../videoCall.helpers";
import { useCallPlaybackParticipant } from "../CallPlaybackGroup";
import { ContinueCallOverlay } from "../ContinueCallOverlay";

type CallVideoProps = {
  stream: MediaStream | null;
  hidden: boolean;
  fit: VideoFit;
  layout: VideoLayout;
  isPeer: boolean;
  isSelf: boolean;
  ariaLabel: string;
};

export const CallVideo: FC<CallVideoProps> = ({
  stream,
  hidden,
  fit,
  layout,
  isPeer,
  isSelf,
  ariaLabel,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { isBlocked, resume } = useCallVideoPlayback(videoRef, stream);
  const isPeerAudioBlocked = useUnit(peerAudioModel.$peerAudioBlocked);
  const isPeerInterrupted = useUnit(peerViewModel.$isPeerInterrupted);
  const { continueCallClicked } = useUnit({
    continueCallClicked: peerAudioModel.continueCallClicked,
  });
  const showContinue = isContinueCallShown({
    videoBlocked: (!hidden || isPeer) && isBlocked,
    soundBlocked: isPeer && isPeerAudioBlocked,
    interrupted: isPeer && isPeerInterrupted,
  });
  const grouped = useCallPlaybackParticipant(
    resume,
    (!hidden || isPeer) && isBlocked && !(isPeer && isPeerInterrupted)
  );
  const zoomAvailable = useUnit(callZoomModel.$isZoomAvailable);
  const zoomable = zoomAvailable && fit === "contain";
  const isZoomed = useUnit(callZoomModel.$isZoomed);
  const isCursorHidden = useUnit(callFullscreenModel.$isCursorHidden);
  const grabbable = zoomable && isZoomed && !isCursorHidden;
  useZoomTransform(videoRef, zoomable);
  useZoomGestures(videoRef, zoomable);
  useStageGeometry(videoRef, zoomable);
  const capability = useUnit(callPictureInPictureLifecycleModel.$capability);
  const nativeTile = useUnit(callPictureInPictureMediaModel.$nativePeerTile);
  const nativePictureInPicture =
    isPeer && (!hidden || !!(stream && stream === nativeTile.stream)) && capability !== "document";
  usePeerVideoRegistration(videoRef, isPeer);
  const mirrored = shouldMirrorCamera(
    isSelf,
    fit === "contain",
    stream?.getVideoTracks()[0] ?? null
  );

  // The video never plays sound: the peer's voice has its own <audio> (PeerAudio).
  return (
    <>
      <Styled.VideoElement
        ref={videoRef}
        aria-label={ariaLabel}
        autoPlay
        playsInline
        muted
        disablePictureInPicture={!nativePictureInPicture}
        onPause={resume}
        onClick={resume}
        data-layout={layout}
        data-mirrored={mirrored}
        data-zoomed={zoomable && isZoomed}
        data-grabbable={grabbable}
        $hidden={hidden}
        $fit={fit}
        $layout={layout}
        $zoomable={zoomable}
        $grabbable={grabbable}
        $mirrored={mirrored}
      />
      {!grouped && showContinue && (
        <ContinueCallOverlay
          onContinue={() => {
            resume();
            continueCallClicked();
          }}
        />
      )}
    </>
  );
};
