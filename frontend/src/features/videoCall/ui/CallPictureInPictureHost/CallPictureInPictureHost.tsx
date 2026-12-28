import type { FC } from "react";

import { CacheProvider, Global } from "@emotion/react";
import { CssBaseline } from "@mui/material";
import { useUnit } from "effector-react";
import { createPortal } from "react-dom";

import { callPictureInPictureLifecycleModel } from "../../model";
import { CallPictureInPicture } from "../CallPictureInPicture";
import {
  usePictureInPictureHost,
  usePictureInPicturePortal,
} from "./CallPictureInPictureHost.hooks";
import * as Styled from "./CallPictureInPictureHost.styled";

export const CallPictureInPictureHost: FC = () => {
  usePictureInPictureHost();
  const openWindow = useUnit(callPictureInPictureLifecycleModel.$openWindow);
  const pipWindow = openWindow?.handle.mode === "document" ? openWindow.handle.window : null;
  const portal = usePictureInPicturePortal(pipWindow);
  if (!portal || !openWindow) return null;
  return createPortal(
    <CacheProvider value={portal.cache}>
      <CssBaseline />
      <Global styles={Styled.documentStyles} />
      <Styled.Frame>
        <CallPictureInPicture ticket={openWindow.ticket} />
      </Styled.Frame>
    </CacheProvider>,
    portal.root
  );
};
