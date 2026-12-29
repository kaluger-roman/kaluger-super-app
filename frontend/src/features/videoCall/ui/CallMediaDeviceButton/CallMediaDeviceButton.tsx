import type { FC } from "react";
import { useId } from "react";

import { WarningAmber as WarningIcon } from "@mui/icons-material";
import { Tooltip } from "@mui/material";
import { useUnit } from "effector-react";

import { callModel, callPictureInPictureMediaModel } from "../../model";
import { RoundCallButton } from "../RoundCallButton";
import { DEVICE_CONTROLS } from "./CallMediaDeviceButton.constants";
import * as Styled from "./CallMediaDeviceButton.styled";

type CallMediaDeviceButtonProps = { device: "mic" | "camera"; size: number; onToggle: () => void };

export const CallMediaDeviceButton: FC<CallMediaDeviceButtonProps> = ({
  device,
  size,
  onToggle,
}) => {
  const { media, audioActive, cameraActive } = useUnit(callPictureInPictureMediaModel.$selfTile);
  const localMediaReady = useUnit(callModel.$localMediaReady);
  const statusId = useId();
  const { onLabel, offLabel, status, OnIcon, OffIcon } = DEVICE_CONTROLS[device];
  const selected = device === "mic" ? media.micOn : media.cameraOn;
  const interrupted = device === "mic" ? !audioActive : media.cameraAvailable && !cameraActive;
  const unavailable = localMediaReady && selected && interrupted;
  const label = selected ? onLabel : offLabel;

  return (
    <Tooltip title={unavailable ? `${status} · ${label}` : label}>
      <Styled.Action>
        <RoundCallButton
          $size={size}
          $tone={selected ? "neutral" : "danger"}
          disabled={!localMediaReady}
          aria-label={label}
          aria-describedby={unavailable ? statusId : undefined}
          onClick={onToggle}
        >
          {selected ? <OnIcon /> : <OffIcon />}
        </RoundCallButton>
        {unavailable && (
          <Styled.DeviceStatus id={statusId} role="status" aria-label={status}>
            <WarningIcon fontSize="small" />
            <Styled.StatusText>{status}</Styled.StatusText>
          </Styled.DeviceStatus>
        )}
      </Styled.Action>
    </Tooltip>
  );
};
