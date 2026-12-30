import type { FC } from "react";

import { useUnit } from "effector-react";

import { callFullscreenModel, callModel } from "../../model";
import { formatCallDuration } from "../../videoCall.helpers";
import { BackgroundAudioHint } from "../BackgroundAudioHint";
import { CallControlBar } from "../CallControlBar";
import { FullscreenControls } from "../FullscreenControls";
import { PeerAudio } from "../PeerAudio";
import { PictureInPictureToggleButton } from "../PictureInPictureToggleButton";
import { useCallActivity, useFullscreenEscape, usePageZoomGuard } from "./ActiveCallScreen.hooks";
import * as Styled from "./ActiveCallScreen.styled";
import { CallStage } from "../CallStage";

export const ActiveCallScreen: FC = () => {
  const peerName = useUnit(callModel.$activePeerName);
  const durationSeconds = useUnit(callModel.$callDurationSeconds);
  const isFullscreen = useUnit(callFullscreenModel.$isFullscreen);
  const isCursorHidden = useUnit(callFullscreenModel.$isCursorHidden);
  const activityHandlers = useCallActivity();
  const controlsInteractive = useUnit(callFullscreenModel.$controlsInteractive);
  useFullscreenEscape();
  usePageZoomGuard();

  return (
    <Styled.Root
      $fullscreen={isFullscreen}
      $hideCursor={isCursorHidden}
      data-fullscreen={isFullscreen}
      data-cursor-hidden={isCursorHidden}
      {...activityHandlers}
    >
      <PeerAudio />

      {!isFullscreen && (
        <Styled.Header>
          <Styled.HeaderInfo>
            <Styled.PeerName variant="h6" noWrap title={peerName}>
              {peerName}
            </Styled.PeerName>
            <Styled.CallTimer variant="body2">
              {formatCallDuration(durationSeconds)}
            </Styled.CallTimer>
          </Styled.HeaderInfo>
          <PictureInPictureToggleButton />
        </Styled.Header>
      )}

      {!isFullscreen && <BackgroundAudioHint />}

      <CallStage />

      {isFullscreen ? (
        <FullscreenControls />
      ) : (
        <Styled.ControlsGuard
          $interactive={controlsInteractive}
          data-testid="call-controls"
          data-interactive={controlsInteractive}
        >
          <CallControlBar />
        </Styled.ControlsGuard>
      )}
    </Styled.Root>
  );
};
