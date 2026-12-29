import type { FC } from "react";

import {
  CallEnd as CallEndIcon,
  ScreenShare as ScreenShareIcon,
  StopScreenShare as StopScreenShareIcon,
} from "@mui/icons-material";
import { useUnit } from "effector-react";

import { callModel } from "../../model";
import { CallMediaDeviceButton } from "../CallMediaDeviceButton";
import { RoundCallButton } from "../RoundCallButton";
import * as Styled from "./CallControlBar.styled";

export const CallControlBar: FC = () => {
  const selfMedia = useUnit(callModel.$selfMediaState);
  const screenShareSupported = useUnit(callModel.$screenShareSupported);
  const localMediaReady = useUnit(callModel.$localMediaReady);
  const actions = useUnit({
    toggleMic: callModel.toggleMic,
    toggleCamera: callModel.toggleCamera,
    toggleScreen: callModel.toggleScreenShare,
    hangUp: callModel.hangUp,
  });

  return (
    <Styled.BarBox>
      <CallMediaDeviceButton device="mic" size={56} onToggle={() => actions.toggleMic()} />
      <CallMediaDeviceButton device="camera" size={56} onToggle={() => actions.toggleCamera()} />

      {screenShareSupported && (
        <RoundCallButton
          $tone={selfMedia.screenSharing ? "active" : "neutral"}
          $size={56}
          disabled={!localMediaReady}
          onClick={() => actions.toggleScreen()}
          aria-label={
            selfMedia.screenSharing ? "Остановить демонстрацию экрана" : "Демонстрация экрана"
          }
        >
          {selfMedia.screenSharing ? <StopScreenShareIcon /> : <ScreenShareIcon />}
        </RoundCallButton>
      )}

      <RoundCallButton
        $tone="danger"
        $size={56}
        $wide
        onClick={() => actions.hangUp()}
        aria-label="Завершить звонок"
      >
        <CallEndIcon />
      </RoundCallButton>
    </Styled.BarBox>
  );
};
