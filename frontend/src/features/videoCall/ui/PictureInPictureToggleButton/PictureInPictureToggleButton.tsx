import type { FC } from "react";

import { PictureInPictureAlt as PictureInPictureIcon } from "@mui/icons-material";
import { Tooltip } from "@mui/material";
import { useUnit } from "effector-react";

import { callPictureInPictureLifecycleModel, callPictureInPictureModel } from "../../model";
import { RoundCallButton } from "../RoundCallButton";

export const PictureInPictureToggleButton: FC = () => {
  const owner = useUnit(callPictureInPictureModel.$owner);
  const capability = useUnit(callPictureInPictureLifecycleModel.$capability);
  const status = useUnit(callPictureInPictureLifecycleModel.$status);
  const openWindow = useUnit(callPictureInPictureLifecycleModel.$openWindow);
  const { openRequested, returnRequested } = useUnit({
    openRequested: callPictureInPictureLifecycleModel.openRequested,
    returnRequested: callPictureInPictureLifecycleModel.returnRequested,
  });
  const retryPrevious = status === "closeFailed" && !openWindow;
  if (!owner || (capability === "unavailable" && !openWindow && !retryPrevious)) return null;
  const label = retryPrevious
    ? "Закрыть предыдущее окно"
    : openWindow
      ? "Закрыть картинку в картинке"
      : "Картинка в картинке";

  return (
    <Tooltip title={label}>
      <span>
        <RoundCallButton
          $tone="neutral"
          $size={40}
          aria-label={label}
          disabled={status === "opening" || status === "closing"}
          onClick={() => (openWindow ? returnRequested(openWindow.ticket) : openRequested(owner))}
        >
          <PictureInPictureIcon />
        </RoundCallButton>
      </span>
    </Tooltip>
  );
};
