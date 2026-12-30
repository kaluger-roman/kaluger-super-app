export type PlaybackEntry = {
  id: string;
  resume: () => void;
  blocked: boolean;
};

export type PlaybackRegistration = {
  setBlocked: (blocked: boolean) => void;
  dispose: () => void;
};

export type PlaybackContext = {
  register: (id: string, resume: () => void) => PlaybackRegistration;
  videoPromptId: string | null;
  continueCall: () => void;
};
