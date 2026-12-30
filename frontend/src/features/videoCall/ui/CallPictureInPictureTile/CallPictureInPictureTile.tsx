import type { FC } from "react";
import { useRef } from "react";

import {
  MicOff as MicOffIcon,
  ScreenShare as ScreenShareIcon,
  VideocamOff as VideocamOffIcon,
} from "@mui/icons-material";
import { Tooltip } from "@mui/material";

import * as Styled from "./CallPictureInPictureTile.styled";
import type { CallPictureInPictureParticipant } from "../../model";
import { CONNECTING_TEXT, STUDENT_MIC_SUSPENDED_TEXT } from "../../videoCall.constants";
import { CallAvatar } from "../CallAvatar";
import { useCallPlaybackParticipant } from "../CallPlaybackGroup";
import { ContinueCallOverlay } from "../ContinueCallOverlay";
import { useCallVideoPlayback } from "../VideoTile";

type CallPictureInPictureTileProps = {
  participant: CallPictureInPictureParticipant;
};

export const CallPictureInPictureTile: FC<CallPictureInPictureTileProps> = ({ participant }) => {
  const { name, media, isSelf, mirrorCamera, videoStatus, audioStatus, stream, videoKind } =
    participant;
  const videoRef = useRef<HTMLVideoElement>(null);
  const { isBlocked, resume } = useCallVideoPlayback(videoRef, stream);
  const sharing = media.screenSharing || videoKind === "screen";
  const continueCall = useCallPlaybackParticipant(resume, Boolean(stream) && isBlocked);
  const placeholderText =
    videoStatus ?? (media.cameraAvailable ? "Камера выключена" : "Камера недоступна");

  return (
    <Styled.Tile
      role="group"
      aria-label={sharing ? "Демонстрация экрана" : name}
      data-testid={sharing ? "pip-screen-tile" : isSelf ? "pip-self-tile" : "pip-peer-tile"}
      data-sharing={sharing}
    >
      <Styled.Content>
        {stream ? (
          <Styled.VideoElement
            ref={videoRef}
            aria-label={videoKind === "screen" ? `Демонстрация экрана: ${name}` : `Видео: ${name}`}
            autoPlay
            muted
            playsInline
            disablePictureInPicture
            onPause={resume}
            data-mirrored={mirrorCamera}
            $share={videoKind === "screen"}
            $mirrored={mirrorCamera}
          />
        ) : (
          <Styled.Placeholder>
            <Styled.Avatar>
              <CallAvatar name={name} size={40} isSelf={isSelf} />
            </Styled.Avatar>
            <Styled.PlaceholderLabel $interrupted={Boolean(videoStatus)}>
              {!videoStatus && <VideocamOffIcon />}
              {placeholderText}
            </Styled.PlaceholderLabel>
          </Styled.Placeholder>
        )}
        {continueCall && <ContinueCallOverlay compact onContinue={continueCall} />}
      </Styled.Content>
      <Styled.Caption>
        <Styled.NameLine>
          <Tooltip title={name}>
            <Styled.Name noWrap>{name}</Styled.Name>
          </Tooltip>
          {sharing && (
            <Styled.Badge $kind="share" aria-label="Демонстрация экрана">
              <ScreenShareIcon />
              <Styled.ShareText>Экран</Styled.ShareText>
            </Styled.Badge>
          )}
          {!sharing && !media.micOn && !audioStatus && (
            <Styled.Badge $kind="muted" aria-label="Микрофон выключен" title="Микрофон выключен">
              <MicOffIcon />
            </Styled.Badge>
          )}
        </Styled.NameLine>
        {!sharing && audioStatus && (
          <Styled.AudioStatus title={audioStatus} aria-label={audioStatus}>
            <MicOffIcon />
            <Styled.FullAudioStatusText>{audioStatus}</Styled.FullAudioStatusText>
            <Styled.CompactAudioStatusText>
              {audioStatus === STUDENT_MIC_SUSPENDED_TEXT
                ? "Микрофон на паузе"
                : audioStatus === CONNECTING_TEXT
                  ? CONNECTING_TEXT
                  : "Звук недоступен"}
            </Styled.CompactAudioStatusText>
          </Styled.AudioStatus>
        )}
      </Styled.Caption>
    </Styled.Tile>
  );
};
