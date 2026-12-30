export type PlaybackEntry = {
  resume: () => void;
  blocked: boolean;
};

export type PlaybackRegistration = {
  setBlocked: (blocked: boolean) => void;
  dispose: () => void;
};

export type PlaybackContext = {
  register: (resume: () => void) => PlaybackRegistration;
};
