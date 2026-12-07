import { useLayoutEffect } from "react";

import { useUnit } from "effector-react";

import { browserSessionModel, isSessionStorageEvent } from "@shared";

import { authBootModel } from "./model";

export const useAppSessionLifecycle = (): void => {
  const { foregrounded, backgrounded, restoredFromHistory, storageChanged } = useUnit({
    foregrounded: authBootModel.pageForegrounded,
    backgrounded: authBootModel.pageBackgrounded,
    restoredFromHistory: authBootModel.pageRestoredFromHistory,
    storageChanged: browserSessionModel.sessionStorageChanged,
  });

  useLayoutEffect(() => {
    let foregroundHandled = false;
    let wasBackgrounded = document.visibilityState !== "visible";

    const handleBlur = () => {
      foregroundHandled = false;
    };
    const handleForeground = (resume: boolean) => {
      if (document.visibilityState === "visible" && !foregroundHandled) {
        foregroundHandled = true;
        wasBackgrounded = false;
        if (resume) foregrounded();
        else storageChanged();
      }
    };
    const handleFocus = () => handleForeground(wasBackgrounded);
    const handleBackground = () => {
      wasBackgrounded = true;
      handleBlur();
      backgrounded();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") handleForeground(true);
      else handleBackground();
    };
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      restoredFromHistory();
      handleForeground(true);
    };
    const handleStorage = (event: StorageEvent) => {
      if (isSessionStorageEvent(event)) storageChanged();
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("pagehide", handleBackground);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("storage", handleStorage);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("pagehide", handleBackground);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("storage", handleStorage);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [backgrounded, foregrounded, restoredFromHistory, storageChanged]);
};
