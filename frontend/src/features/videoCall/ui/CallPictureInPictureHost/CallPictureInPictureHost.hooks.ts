import { useEffect, useState } from "react";

import createCache from "@emotion/cache";
import { useUnit } from "effector-react";

import type { PictureInPicturePortal } from "./CallPictureInPictureHost.types";
import { callModel, callPictureInPictureModel } from "../../model";

export const usePictureInPictureHost = (): void => {
  const callId = useUnit(callModel.$callId);
  const { hostMounted, hostUnmounted } = useUnit({
    hostMounted: callPictureInPictureModel.hostMounted,
    hostUnmounted: callPictureInPictureModel.hostUnmounted,
  });
  useEffect(() => {
    if (!callId) return;
    const owner = { callId, opener: window };
    hostMounted(owner);
    return () => {
      hostUnmounted(owner);
    };
  }, [callId, hostMounted, hostUnmounted]);
};

export const usePictureInPicturePortal = (
  pipWindow: Window | null
): PictureInPicturePortal | null => {
  const [portal, setPortal] = useState<PictureInPicturePortal | null>(null);
  useEffect(() => {
    if (!pipWindow || pipWindow.closed) {
      setPortal(null);
      return;
    }
    const document = pipWindow.document;
    const root = document.createElement("div");
    document.documentElement.lang = "ru";
    document.title = "Super App — звонок";
    document.body.appendChild(root);
    const cache = createCache({ key: "call-pip", container: document.head });
    setPortal({ window: pipWindow, root, cache });
    return () => {
      cache.sheet.flush();
      root.remove();
    };
  }, [pipWindow]);
  return portal?.window === pipWindow ? portal : null;
};
