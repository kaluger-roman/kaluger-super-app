import type { FC } from "react";

import { CallEnd as CallEndIcon } from "@mui/icons-material";
import { useUnit } from "effector-react";

import { callModel } from "../../model";
import { CallMediaDeviceButton } from "../CallMediaDeviceButton";
import { RoundCallButton } from "../RoundCallButton";
import { ScreenShareButton } from "../ScreenShareButton";
import * as Styled from "./CallControlBar.styled";

export const CallControlBar: FC = () => {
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

      <ScreenShareButton size={56} onToggle={() => actions.toggleScreen()} />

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
