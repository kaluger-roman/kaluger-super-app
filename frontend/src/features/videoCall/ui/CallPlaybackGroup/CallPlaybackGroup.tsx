import { useCallback, useMemo, useRef, useState } from "react";
import type { FC, PropsWithChildren } from "react";

import { useUnit } from "effector-react";

import { peerAudioModel } from "../../model";
import { ContinueCallOverlay } from "../ContinueCallOverlay";
import { CallPlaybackContext } from "./CallPlaybackGroup.helpers";
import type { PlaybackEntry } from "./CallPlaybackGroup.types";

type CallPlaybackGroupProps = PropsWithChildren<{
  compact?: boolean;
  onContinueAudio: () => void;
}>;

export const CallPlaybackGroup: FC<CallPlaybackGroupProps> = ({
  children,
  compact = false,
  onContinueAudio,
}) => {
  const peerAudioBlocked = useUnit(peerAudioModel.$peerAudioBlocked);
  const entries = useRef(new Set<PlaybackEntry>());
  const [videoBlocked, setVideoBlocked] = useState(false);
  const updateBlocked = useCallback(
    () => setVideoBlocked(Array.from(entries.current).some((entry) => entry.blocked)),
    []
  );
  const register = useCallback(
    (resume: () => void) => {
      const entry = { resume, blocked: false };
      entries.current.add(entry);
      return {
        setBlocked: (blocked: boolean) => {
          if (!entries.current.has(entry) || entry.blocked === blocked) return;
          entry.blocked = blocked;
          updateBlocked();
        },
        dispose: () => {
          if (entries.current.delete(entry) && entry.blocked) updateBlocked();
        },
      };
    },
    [updateBlocked]
  );
  const context = useMemo(() => ({ register }), [register]);
  const continueCall = () => {
    entries.current.forEach(({ resume }) => resume());
    onContinueAudio();
  };

  return (
    <CallPlaybackContext.Provider value={context}>
      {children}
      {(videoBlocked || peerAudioBlocked) && (
        <ContinueCallOverlay compact={compact} onContinue={continueCall} />
      )}
    </CallPlaybackContext.Provider>
  );
};
