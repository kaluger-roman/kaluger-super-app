import { useContext, useEffect, useId, useRef } from "react";

import { CallPlaybackContext } from "./CallPlaybackGroup.helpers";
import type { PlaybackRegistration } from "./CallPlaybackGroup.types";

// A tap in one call window resumes the media elements registered in that window.
export const useCallPlaybackParticipant = (
  resume: () => void,
  blocked: boolean
): (() => void) | null => {
  const group = useContext(CallPlaybackContext);
  const id = useId();
  const register = group?.register;
  const registration = useRef<PlaybackRegistration | null>(null);
  useEffect(() => {
    if (!register) return;
    const entry = register(id, resume);
    registration.current = entry;
    return () => {
      entry.dispose();
      registration.current = null;
    };
  }, [register, id, resume]);
  useEffect(() => {
    registration.current?.setBlocked(blocked);
  }, [register, resume, blocked]);
  return group?.videoPromptId === id ? group.continueCall : null;
};
