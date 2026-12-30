import type { FC } from "react";

import { useUnit } from "effector-react";

import {
  callBannerModel,
  callFullscreenModel,
  callModel,
  callStageModel,
  callPictureInPictureMediaModel,
  callPictureInPictureLifecycleModel,
  peerViewModel,
  peerAudioModel,
} from "../../model";
import { CONNECTING_TEXT } from "../../videoCall.constants";
import { CallPlaybackGroup } from "../CallPlaybackGroup";
import { CallStatusBanner } from "../CallStatusBanner";
import { VideoTile } from "../VideoTile";
import { useDoubleTapToggle } from "./CallStage.hooks";
import * as Styled from "./CallStage.styled";

export const CallStage: FC = () => {
  const peerName = useUnit(callModel.$activePeerName);
  const continueCallClicked = useUnit(peerAudioModel.continueCallClicked);
  const isFullscreen = useUnit(callFullscreenModel.$isFullscreen);
  const doubleTapHandlers = useDoubleTapToggle();
  const selfMedia = useUnit(callModel.$selfMediaState);
  const peerMedia = useUnit(peerViewModel.$shownPeerMedia);
  const isPeerInterrupted = useUnit(peerViewModel.$isPeerInterrupted);
  const localStream = useUnit(callModel.$localStream);
  const localScreen = useUnit(callModel.$screenStream);
  const selfTile = useUnit(callPictureInPictureMediaModel.$selfCameraTile);
  const selfPrimary = useUnit(callPictureInPictureMediaModel.$selfTile);
  const peerCamera = useUnit(callPictureInPictureMediaModel.$peerCameraTile);
  const selfVideoStatus =
    localStream && selfTile.videoStatus !== CONNECTING_TEXT ? selfTile.videoStatus : null;
  const callBanner = useUnit(callBannerModel.$callBannerText);
  const pipError = useUnit(callPictureInPictureLifecycleModel.$errorText);
  const bannerText = [callBanner, pipError].filter(Boolean).join(" ");
  const { incoming, outgoing, compactPip, primaryStream, peerScreenStatus } = useUnit(
    callStageModel.$presentation
  );

  // The registered remote stage keeps the same element across layout changes.
  return (
    <Styled.StageBox $fullscreen={isFullscreen} $sharing={compactPip}>
      {bannerText && !isFullscreen && (
        <Styled.BannerSlot>
          <CallStatusBanner text={bannerText} />
        </Styled.BannerSlot>
      )}

      <CallPlaybackGroup onContinueAudio={continueCallClicked}>
        <Styled.RemoteWrap
          $screen={incoming}
          $compact={outgoing}
          $interrupted={isPeerInterrupted}
          $fullscreen={isFullscreen}
          data-testid="remote-stage"
          {...doubleTapHandlers}
        >
          <VideoTile
            name={peerName}
            media={peerMedia}
            variant={
              outgoing
                ? isFullscreen
                  ? "remoteCompactFullscreen"
                  : "remoteCompact"
                : isFullscreen
                  ? "fullscreen"
                  : incoming
                    ? "remoteScreen"
                    : "remote"
            }
            stream={primaryStream}
            videoStatus={peerScreenStatus}
          />
        </Styled.RemoteWrap>

        {outgoing && (
          <Styled.LocalScreen data-testid="local-screen" {...doubleTapHandlers}>
            <VideoTile
              name="Вы"
              media={selfMedia}
              stream={selfPrimary.stream ?? localScreen}
              variant={isFullscreen ? "localScreenFullscreen" : "localScreen"}
              videoStatus={selfPrimary.videoStatus}
            />
          </Styled.LocalScreen>
        )}
        {incoming && (
          <Styled.PeerCamera
            $fullscreen={isFullscreen}
            data-testid="peer-camera"
            {...doubleTapHandlers}
          >
            <VideoTile
              name={peerName}
              media={peerCamera.media}
              stream={peerCamera.stream}
              variant="peerCamera"
              videoStatus={peerCamera.videoStatus}
            />
          </Styled.PeerCamera>
        )}
        {(!isFullscreen || compactPip) && (
          <Styled.LocalPip $compact={compactPip} data-testid="local-pip" data-compact={compactPip}>
            <VideoTile
              name="Вы"
              media={selfTile.media}
              variant={compactPip ? "selfCompact" : "self"}
              stream={selfTile.stream ?? localStream}
              videoStatus={selfVideoStatus}
            />
          </Styled.LocalPip>
        )}
      </CallPlaybackGroup>
    </Styled.StageBox>
  );
};
