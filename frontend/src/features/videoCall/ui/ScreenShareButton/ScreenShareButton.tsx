import type { FC } from "react";

import {
  ScreenShare as ScreenShareIcon,
  StopScreenShare as StopScreenShareIcon,
} from "@mui/icons-material";
import { useUnit } from "effector-react";

import { callModel, screenShareModel } from "../../model";
import { RoundCallButton } from "../RoundCallButton";

type ScreenShareButtonProps = { size: number; onToggle: () => void };

export const ScreenShareButton: FC<ScreenShareButtonProps> = ({ size, onToggle }) => {
  const supported = useUnit(callModel.$screenShareSupported);
  const ready = useUnit(callModel.$localMediaReady);
  const { screenSharing } = useUnit(callModel.$selfMediaState);
  const pending = useUnit(screenShareModel.$pending);
  if (!supported) return null;
  const label = screenSharing ? "Остановить демонстрацию экрана" : "Демонстрация экрана";
  return (
    <RoundCallButton
      $tone={screenSharing ? "active" : "neutral"}
      $size={size}
      disabled={!ready || pending}
      aria-label={label}
      aria-pressed={screenSharing}
      title={label}
      onClick={onToggle}
    >
      {screenSharing ? <StopScreenShareIcon /> : <ScreenShareIcon />}
    </RoundCallButton>
  );
};
