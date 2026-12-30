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
  const [blockedVideoId, setBlockedVideoId] = useState<string | null>(null);
  const updateBlocked = useCallback(
    () => setBlockedVideoId(Array.from(entries.current).find((entry) => entry.blocked)?.id ?? null),
    []
  );
  const register = useCallback(
    (id: string, resume: () => void) => {
      const entry = { id, resume, blocked: false };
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
  const continueCall = useCallback(() => {
    entries.current.forEach(({ resume }) => resume());
    onContinueAudio();
  }, [onContinueAudio]);
  // Sound belongs to the whole call; a video-only refusal belongs to one blocked tile.
  const videoPromptId = peerAudioBlocked ? null : blockedVideoId;
  const context = useMemo(
    () => ({ register, videoPromptId, continueCall }),
    [register, videoPromptId, continueCall]
  );

  return (
    <CallPlaybackContext.Provider value={context}>
      {children}
      {peerAudioBlocked && <ContinueCallOverlay compact={compact} onContinue={continueCall} />}
    </CallPlaybackContext.Provider>
  );
};
