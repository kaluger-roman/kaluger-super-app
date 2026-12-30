import type { FC } from "react";

import { CallEnd as CallEndIcon, OpenInNew as OpenInNewIcon } from "@mui/icons-material";
import { Tooltip } from "@mui/material";
import { useUnit } from "effector-react";

import { callModel, callPictureInPictureLifecycleModel } from "../../model";
import type { PictureInPictureTicket } from "../../model";
import { CallMediaDeviceButton } from "../CallMediaDeviceButton";
import { RoundCallButton } from "../RoundCallButton";
import { ScreenShareButton } from "../ScreenShareButton";
import * as Styled from "./CallPictureInPictureControls.styled";

type CallPictureInPictureControlsProps = { ticket: PictureInPictureTicket };

export const CallPictureInPictureControls: FC<CallPictureInPictureControlsProps> = ({ ticket }) => {
  const supported = useUnit(callModel.$screenShareSupported);
  const { actionRequested, returnRequested } = useUnit({
    actionRequested: callPictureInPictureLifecycleModel.actionRequested,
    returnRequested: callPictureInPictureLifecycleModel.returnRequested,
  });
  return (
    <Styled.Controls
      $screenSupported={supported}
      role="group"
      aria-label="Управление звонком"
      data-testid="pip-controls"
    >
      <CallMediaDeviceButton
        device="mic"
        size={40}
        onToggle={() => actionRequested({ ticket, action: "mic" })}
      />
      <CallMediaDeviceButton
        device="camera"
        size={40}
        onToggle={() => actionRequested({ ticket, action: "camera" })}
      />
      <ScreenShareButton size={40} onToggle={() => actionRequested({ ticket, action: "screen" })} />
      <Tooltip title="Завершить звонок">
        <RoundCallButton
          $size={40}
          $tone="danger"
          aria-label="Завершить звонок"
          onClick={() => actionRequested({ ticket, action: "hangUp" })}
        >
          <CallEndIcon />
        </RoundCallButton>
      </Tooltip>
      <Tooltip title="Вернуться к звонку">
        <RoundCallButton
          $size={40}
          $tone="active"
          aria-label="Вернуться к звонку"
          onClick={() => returnRequested(ticket)}
        >
          <OpenInNewIcon />
        </RoundCallButton>
      </Tooltip>
    </Styled.Controls>
  );
};
