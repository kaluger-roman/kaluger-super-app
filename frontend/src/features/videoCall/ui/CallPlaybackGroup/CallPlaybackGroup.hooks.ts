import { useContext, useEffect, useRef } from "react";

import { CallPlaybackContext } from "./CallPlaybackGroup.helpers";
import type { PlaybackRegistration } from "./CallPlaybackGroup.types";

// A tap in one call window resumes the media elements registered in that window.
export const useCallPlaybackParticipant = (resume: () => void, blocked: boolean): boolean => {
  const group = useContext(CallPlaybackContext);
  const registration = useRef<PlaybackRegistration | null>(null);
  useEffect(() => {
    if (!group) return;
    const entry = group.register(resume);
    registration.current = entry;
    return () => {
      entry.dispose();
      registration.current = null;
    };
  }, [group, resume]);
  useEffect(() => {
    registration.current?.setBlocked(blocked);
  }, [group, resume, blocked]);
  return group !== null;
};
