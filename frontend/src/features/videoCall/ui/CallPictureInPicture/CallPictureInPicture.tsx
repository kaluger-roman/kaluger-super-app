import type { FC } from "react";

import { useUnit } from "effector-react";

import { callPictureInPictureMediaModel, callPictureInPictureLifecycleModel } from "../../model";
import type { PictureInPictureTicket } from "../../model";
import { CallPictureInPictureControls } from "../CallPictureInPictureControls";
import { CallPictureInPictureTile } from "../CallPictureInPictureTile";
import * as Styled from "./CallPictureInPicture.styled";

type CallPictureInPictureProps = { ticket: PictureInPictureTicket };

export const CallPictureInPicture: FC<CallPictureInPictureProps> = ({ ticket }) => {
  const peer = useUnit(callPictureInPictureMediaModel.$peerTile);
  const self = useUnit(callPictureInPictureMediaModel.$selfTile);
  const shareSide = useUnit(callPictureInPictureMediaModel.$shareSide);
  const callBanner = useUnit(callPictureInPictureMediaModel.$bannerText);
  const pipError = useUnit(callPictureInPictureLifecycleModel.$errorText);
  const statusText = [callBanner, pipError].filter(Boolean).join(" ");

  return (
    <Styled.Root role="region" aria-label="Плавающее окно звонка" data-testid="call-pip">
      {statusText && (
        <Styled.StatusLine role="status" title={statusText}>
          <Styled.StatusDot />
          {statusText}
        </Styled.StatusLine>
      )}
      <Styled.Tiles
        role="group"
        aria-label="Участники звонка"
        $shareSide={shareSide}
        data-testid="pip-tiles"
        data-share-side={shareSide ?? "none"}
      >
        <CallPictureInPictureTile participant={peer} ticket={ticket} />
        <CallPictureInPictureTile participant={self} ticket={ticket} />
      </Styled.Tiles>
      <CallPictureInPictureControls ticket={ticket} />
    </Styled.Root>
  );
};
