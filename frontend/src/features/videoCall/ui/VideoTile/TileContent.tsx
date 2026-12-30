import type { FC } from "react";

import { VideocamOff as VideocamOffIcon } from "@mui/icons-material";
import { Tooltip, useMediaQuery } from "@mui/material";
import { useUnit } from "effector-react";

import { peerViewModel } from "../../model";
import { SHORT_STAGE_QUERY } from "../../videoCall.constants";
import type { CallMediaState } from "../../videoCall.types";
import { CallAvatar } from "../CallAvatar";
import { InterruptionLabel } from "../InterruptionLabel";
import { CallVideo } from "./CallVideo";
import {
  getCameraLabel,
  getTileContentKind,
  getVideoFit,
  getVideoLayout,
} from "./VideoTile.helpers";
import * as Styled from "./VideoTile.styled";
import type { TileVariantConfig } from "./VideoTile.types";

type TileContentProps = {
  name: string;
  media: CallMediaState;
  stream: MediaStream | null;
  config: TileVariantConfig;
  videoStatus: string | null;
};

export const TileContent: FC<TileContentProps> = ({ name, media, stream, config, videoStatus }) => {
  const isPeerInterrupted = useUnit(peerViewModel.$isPeerInterrupted);
  const interrupted = config.isPeer && isPeerInterrupted;
  const kind = getTileContentKind(media);
  const showVideo = kind !== "placeholder" && !videoStatus;
  const shortStage = useMediaQuery(SHORT_STAGE_QUERY);

  return (
    <>
      {stream && (
        <CallVideo
          stream={stream}
          hidden={!showVideo}
          fit={getVideoFit(kind)}
          layout={getVideoLayout(kind, config, shortStage)}
          isPeer={config.isPeer}
          isSelf={config.selfAvatar}
          videoInterrupted={Boolean(videoStatus)}
          ariaLabel={kind === "screen" ? `Демонстрация экрана: ${name}` : `Видео: ${name}`}
        />
      )}
      {!showVideo && (
        <Styled.PlaceholderColumn
          aria-label={
            !interrupted && !videoStatus && !config.showCameraLabel
              ? getCameraLabel(media)
              : undefined
          }
        >
          <CallAvatar name={name} size={config.avatarSize} isSelf={config.selfAvatar} />
          {interrupted && <InterruptionLabel />}
          {videoStatus && (
            <Tooltip title={videoStatus}>
              <Styled.SelfInterruptionLabel
                variant="caption"
                role="status"
                aria-label={videoStatus}
              >
                {config.showCameraLabel ? videoStatus : <VideocamOffIcon fontSize="small" />}
              </Styled.SelfInterruptionLabel>
            </Tooltip>
          )}
          {!interrupted && !videoStatus && config.showCameraLabel && (
            <Styled.PlaceholderLabel variant="body2">
              <VideocamOffIcon fontSize="small" />
              {getCameraLabel(media)}
            </Styled.PlaceholderLabel>
          )}
        </Styled.PlaceholderColumn>
      )}
    </>
  );
};
