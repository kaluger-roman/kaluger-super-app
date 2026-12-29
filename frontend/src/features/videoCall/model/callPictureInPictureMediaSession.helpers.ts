import type {
  CallPictureInPictureMediaSession,
  CallPictureInPictureMediaSessionAction,
  CallPictureInPictureMediaSessionCallbacks,
  CallPictureInPictureMediaSessionState,
  EnterPictureInPictureReason,
} from "./callPictureInPicture.types";

const isCallMediaSession = (session: unknown): session is CallPictureInPictureMediaSession =>
  typeof session === "object" &&
  session !== null &&
  "setActionHandler" in session &&
  typeof session.setActionHandler === "function";

const getMediaSession = (navigator: Navigator): CallPictureInPictureMediaSession | null => {
  if (!("mediaSession" in navigator)) return null;
  try {
    const session = navigator.mediaSession;
    return isCallMediaSession(session) ? session : null;
  } catch {
    return null;
  }
};

const getEnterReason = (details: unknown): EnterPictureInPictureReason | undefined => {
  if (
    typeof details !== "object" ||
    details === null ||
    !("enterPictureInPictureReason" in details)
  ) {
    return undefined;
  }
  const reason = details.enterPictureInPictureReason;
  return reason === "useraction" || reason === "contentoccluded" || reason === "other"
    ? reason
    : undefined;
};

const actionOwners = new WeakMap<
  CallPictureInPictureMediaSession,
  Map<CallPictureInPictureMediaSessionAction, symbol>
>();
const sessionOwners = new WeakMap<CallPictureInPictureMediaSession, symbol>();

const syncIndicators = (
  session: CallPictureInPictureMediaSession,
  { microphoneActive, cameraActive }: CallPictureInPictureMediaSessionState
): void => {
  try {
    session.setMicrophoneActive?.(microphoneActive);
  } catch {
    // An unsupported indicator should not prevent the independent camera update.
  }
  try {
    session.setCameraActive?.(cameraActive);
  } catch {
    // The call media state remains authoritative.
  }
};

export const registerPictureInPictureMediaSession = (
  navigator: Navigator,
  callbacks: CallPictureInPictureMediaSessionCallbacks
): ((clearIndicators?: boolean) => void) => {
  const session = getMediaSession(navigator);
  if (!session) return () => undefined;
  const owners =
    actionOwners.get(session) ?? new Map<CallPictureInPictureMediaSessionAction, symbol>();
  actionOwners.set(session, owners);
  const owner = Symbol();
  sessionOwners.set(session, owner);
  const actions: Record<
    CallPictureInPictureMediaSessionAction,
    ((details: unknown) => void) | undefined
  > = {
    enterpictureinpicture: callbacks.enterPictureInPicture
      ? (details) => callbacks.enterPictureInPicture?.(getEnterReason(details))
      : undefined,
    togglemicrophone: callbacks.toggleMicrophone,
    togglecamera: callbacks.toggleCamera,
    hangup: callbacks.hangUp,
  };
  const supported: CallPictureInPictureMediaSessionAction[] = [];
  for (const action of Object.keys(actions) as CallPictureInPictureMediaSessionAction[]) {
    const callback = actions[action];
    if (!callback) continue;
    try {
      session.setActionHandler(action, (details) => {
        if (sessionOwners.get(session) === owner && owners.get(action) === owner) callback(details);
      });
      owners.set(action, owner);
      supported.push(action);
    } catch {
      // Browsers throw for individual actions they do not recognize.
    }
  }
  return (clearIndicators = false) => {
    for (const action of supported) {
      if (owners.get(action) !== owner) continue;
      owners.delete(action);
      try {
        session.setActionHandler(action, null);
      } catch {
        // The stale callback has already been invalidated even if the API refuses to remove it.
      }
    }
    if (sessionOwners.get(session) === owner) {
      sessionOwners.delete(session);
      if (clearIndicators)
        syncIndicators(session, { microphoneActive: false, cameraActive: false });
    }
  };
};

export const syncPictureInPictureMediaSession = (
  navigator: Navigator,
  state: CallPictureInPictureMediaSessionState
): void => {
  const session = getMediaSession(navigator);
  if (!session) return;
  syncIndicators(session, state);
};
