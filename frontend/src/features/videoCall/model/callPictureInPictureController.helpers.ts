import type {
  CallPictureInPictureHandle,
  NativePictureInPictureHandle,
} from "./callPictureInPicture.types";
import {
  getPictureInPictureCapability,
  isNativePictureInPictureReady,
  isPictureInPictureHandleOpen,
  isSamePictureInPictureHandle,
  supportsNativeAutoPictureInPicture,
} from "./callPictureInPictureBrowser.helpers";
import {
  CLOSE_FAILED_TEXT,
  NATIVE_UNREADY_TEXT,
  OPEN_FAILED_TEXT,
} from "./callPictureInPictureState.constants";
import type {
  PictureInPictureBrowserObservation,
  PictureInPictureControllerEvent,
  PictureInPictureControllerState,
  PictureInPictureOpenRequest,
  PictureInPictureOperation,
  PictureInPictureOrigin,
  PictureInPictureOwner,
  PictureInPictureSnapshot,
  PictureInPictureTicket,
  PictureInPictureTransition,
  PictureInPictureWindow,
} from "./callPictureInPictureState.types";

const hasUserActivation = (owner: PictureInPictureOwner | null): boolean => {
  const navigator = owner?.opener.navigator;
  if (!navigator || !("userActivation" in navigator)) return false;
  const activation = navigator.userActivation;
  return (
    typeof activation === "object" &&
    activation !== null &&
    "isActive" in activation &&
    activation.isActive === true
  );
};

// Keep browser reads in an effect, outside the reactive transition. Its result is reduced
// against the current Effector state, rather than a state captured before the effect ran.
export const observePictureInPictureEvent = ({
  state,
  event,
}: {
  state: PictureInPictureControllerState;
  event: PictureInPictureControllerEvent;
}): PictureInPictureBrowserObservation => {
  const context = event.type === "context" ? event.context : state.context;
  const handles = [
    state.operation?.pendingNativeHandle,
    event.type === "opened" || event.type === "nativeEntered" ? event.handle : null,
  ];
  return {
    event,
    context,
    capability: context.owner
      ? getPictureInPictureCapability(context.owner.opener, context.video)
      : "unavailable",
    nativeReady: Boolean(
      context.owner &&
      context.video &&
      context.track &&
      isNativePictureInPictureReady(context.video, context.track)
    ),
    nativeAutoSupported: supportsNativeAutoPictureInPicture(context.video),
    userActivated: hasUserActivation(context.owner),
    visible: context.owner ? context.owner.opener.document.visibilityState !== "hidden" : true,
    focused: context.owner ? context.owner.opener.document.hasFocus() : false,
    openHandles: handles.filter((handle): handle is CallPictureInPictureHandle =>
      Boolean(handle && isPictureInPictureHandleOpen(handle))
    ),
  };
};

const isObservedOpen = (
  observation: PictureInPictureBrowserObservation,
  handle: CallPictureInPictureHandle
): boolean =>
  observation.openHandles.some((current) => isSamePictureInPictureHandle(current, handle));

const nativeSourceReady = (
  state: PictureInPictureControllerState,
  operation: PictureInPictureOperation
): boolean =>
  !operation.retired &&
  operation.ticket.owner === state.context.owner &&
  operation.nativeVideo === state.context.video &&
  operation.nativeTrack === state.context.track &&
  state.nativeReady;

export const currentPictureInPictureTicket = (
  state: PictureInPictureControllerState
): PictureInPictureTicket | null => {
  const operation = state.operation;
  return operation?.window &&
    !operation.retired &&
    operation.ticket.owner === state.context.owner &&
    (operation.status === "open" || operation.status === "closeFailed")
    ? operation.ticket
    : null;
};

export const toPictureInPictureSnapshot = (
  state: PictureInPictureControllerState
): PictureInPictureSnapshot => ({
  owner: state.context.owner,
  capability: state.capability,
  status: state.operation?.status ?? "closed",
  openWindow: currentPictureInPictureTicket(state) ? (state.operation?.window ?? null) : null,
  errorText: state.errorText,
});

const beginClose = (state: PictureInPictureControllerState): PictureInPictureTransition => {
  const operation = state.operation;
  if (!operation) return { state };
  const closing: PictureInPictureOperation =
    operation.status === "closing"
      ? operation
      : {
          ...operation,
          status: "closing",
          switchingSource: undefined,
          closingDeparture: state.departureGeneration,
        };
  const handle = closing.window?.handle ?? closing.pendingNativeHandle;
  if (!handle || closing.closePending) return { state: { ...state, operation: closing } };
  return {
    state: { ...state, operation: { ...closing, closePending: true } },
    close: { ticket: closing.ticket, handle, retired: closing.retired },
  };
};

const retiredOperation = (window: PictureInPictureWindow): PictureInPictureOperation => ({
  ticket: window.ticket,
  mode: window.handle.mode,
  retired: true,
  nativeVideo: window.handle.mode === "native" ? window.handle.video : null,
  nativeTrack: null,
  status: "closeFailed",
  window,
  closePending: false,
  closingDeparture: null,
  pendingNativeHandle: null,
});

const release = (
  state: PictureInPictureControllerState,
  operation: PictureInPictureOperation,
  suppress = true
): PictureInPictureTransition => {
  const currentOwner = !operation.retired && operation.ticket.owner === state.context.owner;
  // Releasing an older cancelled request must not suppress a later departure.
  const suppressAuto =
    currentOwner &&
    suppress &&
    (operation.closingDeparture === null ||
      operation.closingDeparture === state.departureGeneration);
  const [retired, ...remaining] = state.retiredWindows;
  const next = {
    ...state,
    operation: retired ? retiredOperation(retired) : null,
    retiredWindows: remaining,
    autoSuppressed: suppressAuto || state.autoSuppressed,
    errorText: retired
      ? CLOSE_FAILED_TEXT
      : operation.window && state.errorText === CLOSE_FAILED_TEXT
        ? null
        : state.errorText,
  };
  return {
    ...(retired ? beginClose(next) : { state: next }),
    ...(currentOwner && operation.window ? { closedOwner: operation.ticket.owner } : {}),
  };
};

const canHaveNativeAutoEntry = (state: PictureInPictureControllerState): boolean =>
  state.capability === "native" &&
  state.nativeReady &&
  state.nativeAutoSupported &&
  !state.operation;

const refresh = (state: PictureInPictureControllerState): PictureInPictureTransition => {
  if (
    state.away &&
    !state.autoSuppressed &&
    !state.nativeAutoDeparture &&
    canHaveNativeAutoEntry(state)
  ) {
    return { state: { ...state, nativeAutoDeparture: true } };
  }
  const operation = state.operation;
  if (operation?.mode !== "native" || operation.status === "closing") return { state };
  const ready = nativeSourceReady(state, operation);
  if (
    operation.switchingSource &&
    operation.nativeVideo === state.context.video &&
    operation.ticket.owner === state.context.owner &&
    operation.nativeTrack === state.context.track &&
    state.context.track
  ) {
    // React attaches the selected stream after the model changes. Until the same element
    // starts playing it, "emptied" and "loadedmetadata" do not mean the call was lost.
    if (!ready) return { state };
    return { state: { ...state, operation: { ...operation, switchingSource: undefined } } };
  }
  if (operation.status === "closeFailed") {
    // An actual refused exit retains its resource and can become usable again.
    return { state: ready ? { ...state, operation: { ...operation, status: "open" } } : state };
  }
  return ready ? { state } : beginClose(state);
};

const updateContext = (
  state: PictureInPictureControllerState,
  observation: PictureInPictureBrowserObservation
): PictureInPictureTransition => {
  const { context, capability, nativeReady, nativeAutoSupported, visible, focused } = observation;
  const next = {
    ...state,
    context,
    capability,
    nativeReady,
    nativeAutoSupported,
    manualNativeEntryPending:
      state.context.video === context.video && state.manualNativeEntryPending,
  };
  const operation = state.operation;
  if (
    operation?.mode === "native" &&
    operation.status === "open" &&
    !operation.retired &&
    operation.ticket.owner === context.owner &&
    operation.nativeVideo === context.video &&
    context.track &&
    operation.nativeTrack !== context.track &&
    state.context.display !== context.display
  ) {
    const switchingSource = nativeReady
      ? undefined
      : { ticket: operation.ticket, track: context.track };
    return {
      state: {
        ...next,
        operation: { ...operation, nativeTrack: context.track, switchingSource },
      },
      nativeSwitch: switchingSource,
    };
  }
  if (state.context.owner === context.owner) return refresh(next);
  return beginClose({
    ...next,
    visible,
    focused,
    away: Boolean(context.owner && (!visible || !focused)),
    autoSuppressed: false,
    nativeAutoDeparture: Boolean(
      context.owner && (!visible || !focused) && canHaveNativeAutoEntry(next)
    ),
    rejectLateNativeEntry: false,
    manualNativeEntryPending: false,
    errorText: null,
  });
};

const depart = (state: PictureInPictureControllerState): PictureInPictureTransition =>
  state.away
    ? { state }
    : {
        state: {
          ...state,
          away: true,
          departureGeneration: state.departureGeneration + 1,
          autoSuppressed: false,
          nativeAutoDeparture: canHaveNativeAutoEntry(state),
          rejectLateNativeEntry: false,
          manualNativeEntryPending: false,
        },
      };

const returnFromAway = (state: PictureInPictureControllerState): PictureInPictureTransition =>
  state.away
    ? beginClose({
        ...state,
        away: false,
        autoSuppressed: true,
        rejectLateNativeEntry:
          state.nativeAutoDeparture ||
          (state.operation?.mode === "native" && state.operation.status === "opening"),
        nativeAutoDeparture: false,
        manualNativeEntryPending: false,
      })
    : { state };

const newOperation = (
  state: PictureInPictureControllerState,
  owner: PictureInPictureOwner,
  mode: PictureInPictureOperation["mode"]
): PictureInPictureOperation => ({
  ticket: { owner },
  mode,
  retired: false,
  nativeVideo: mode === "native" ? state.context.video : null,
  nativeTrack: mode === "native" ? state.context.track : null,
  status: "opening",
  window: null,
  closePending: false,
  closingDeparture: null,
  pendingNativeHandle: null,
});

const startOpen = (
  state: PictureInPictureControllerState,
  owner: PictureInPictureOwner,
  origin: PictureInPictureOrigin
): PictureInPictureTransition => {
  if (state.context.owner !== owner || (origin === "auto" && state.autoSuppressed))
    return { state };
  if (state.operation) {
    // A previous call's refusal must remain retryable without granting its controls to this call.
    return origin === "manual" &&
      state.operation.status === "closeFailed" &&
      (state.operation.retired || state.operation.ticket.owner !== owner)
      ? beginClose(state)
      : { state };
  }
  const next =
    origin === "manual"
      ? {
          ...state,
          autoSuppressed: false,
          rejectLateNativeEntry: false,
          manualNativeEntryPending: false,
          errorText: null,
        }
      : state;
  const mode = next.capability;
  if (mode === "unavailable" || (mode === "native" && !next.nativeReady)) {
    return {
      state:
        origin === "manual"
          ? {
              ...next,
              errorText: mode === "native" ? NATIVE_UNREADY_TEXT : OPEN_FAILED_TEXT,
            }
          : next,
    };
  }
  const operation = newOperation(next, owner, mode);
  return {
    state: { ...next, operation },
    request: {
      ticket: operation.ticket,
      origin,
      nativeVideo: operation.nativeVideo,
      nativeTrack: operation.nativeTrack,
    },
  };
};

const closeStaleHandle = (
  state: PictureInPictureControllerState,
  owner: PictureInPictureOwner,
  handle: CallPictureInPictureHandle
): PictureInPictureTransition => {
  const window = { ticket: { owner }, handle };
  if (!state.operation) return beginClose({ ...state, operation: retiredOperation(window) });
  return { state, close: { ...window, retired: true } };
};

const opened = (
  state: PictureInPictureControllerState,
  ticket: PictureInPictureTicket,
  handle: CallPictureInPictureHandle,
  observation: PictureInPictureBrowserObservation
): PictureInPictureTransition => {
  const operation = state.operation;
  if (!operation || operation.ticket !== ticket) {
    const current = operation?.window?.handle;
    return current && isSamePictureInPictureHandle(current, handle)
      ? { state }
      : closeStaleHandle(state, ticket.owner, handle);
  }
  const pending = operation.pendingNativeHandle;
  const currentHandle = pending && isObservedOpen(observation, pending) ? pending : handle;
  const nextOperation = {
    ...operation,
    pendingNativeHandle: null,
    window: { ticket, handle: currentHandle },
  };
  const next = { ...state, operation: nextOperation };
  if (!isObservedOpen(observation, currentHandle)) return release(next, nextOperation);
  if (
    operation.status === "closing" ||
    next.context.owner !== ticket.owner ||
    (currentHandle.mode === "native" && !nativeSourceReady(next, nextOperation))
  ) {
    return beginClose(next);
  }
  return { state: { ...next, errorText: null, operation: { ...nextOperation, status: "open" } } };
};

const openRejected = (
  state: PictureInPictureControllerState,
  request: PictureInPictureOpenRequest,
  observation: PictureInPictureBrowserObservation
): PictureInPictureTransition => {
  const operation = state.operation;
  if (operation?.ticket !== request.ticket) return { state };
  const next =
    operation.status === "opening" &&
    state.context.owner === request.ticket.owner &&
    request.origin === "manual"
      ? { ...state, errorText: OPEN_FAILED_TEXT }
      : state;
  if (operation.pendingNativeHandle && isObservedOpen(observation, operation.pendingNativeHandle)) {
    const closing: PictureInPictureOperation = {
      ...operation,
      status: "closing",
      closingDeparture: operation.closingDeparture ?? state.departureGeneration,
    };
    return opened(
      { ...next, operation: closing },
      request.ticket,
      operation.pendingNativeHandle,
      observation
    );
  }
  return release(next, operation, operation.status === "closing");
};

const nativeEntered = (
  state: PictureInPictureControllerState,
  owner: PictureInPictureOwner,
  handle: NativePictureInPictureHandle,
  observation: PictureInPictureBrowserObservation
): PictureInPictureTransition => {
  if (state.context.owner !== owner || state.context.video !== handle.video) {
    return state.context.video === handle.video
      ? { state }
      : closeStaleHandle(state, owner, handle);
  }
  const operation = state.operation;
  if (operation) {
    if (operation.window && isSamePictureInPictureHandle(operation.window.handle, handle))
      return { state };
    if (
      !operation.window &&
      operation.mode === "native" &&
      operation.nativeVideo === handle.video
    ) {
      const next = { ...state, operation: { ...operation, pendingNativeHandle: handle } };
      return operation.status === "closing" ? beginClose(next) : { state: next };
    }
    return closeStaleHandle(state, owner, handle);
  }
  const manualEntry =
    state.visible && state.focused && (state.manualNativeEntryPending || observation.userActivated);
  const next = { ...state, nativeAutoDeparture: false, manualNativeEntryPending: false };
  const entry = newOperation(next, owner, "native");
  // Only a departure with browser-driven native auto entry can have an unidentified late enter.
  // A trusted interaction with the native menu or active user gesture permits a fresh manual entry.
  if (
    next.capability !== "native" ||
    !next.nativeReady ||
    (next.autoSuppressed && (next.away || (next.rejectLateNativeEntry && !manualEntry)))
  ) {
    const rejected: PictureInPictureOperation = {
      ...entry,
      status: "closing",
      closingDeparture: next.departureGeneration,
    };
    return opened({ ...next, operation: rejected }, entry.ticket, handle, observation);
  }
  return opened(
    {
      ...next,
      operation: entry,
      autoSuppressed: false,
      rejectLateNativeEntry: false,
      errorText: null,
    },
    entry.ticket,
    handle,
    observation
  );
};

const closeFinished = (
  state: PictureInPictureControllerState,
  event: Extract<PictureInPictureControllerEvent, { type: "closeFinished" }>
): PictureInPictureTransition => {
  const operation = state.operation;
  if (!operation || operation.ticket !== event.request.ticket) {
    if (event.closed || !event.request.retired) return { state };
    const retired = { ticket: event.request.ticket, handle: event.request.handle };
    if (!operation) {
      return {
        state: { ...state, operation: retiredOperation(retired), errorText: CLOSE_FAILED_TEXT },
      };
    }
    if (
      (operation.window && isSamePictureInPictureHandle(operation.window.handle, retired.handle)) ||
      state.retiredWindows.some((window) =>
        isSamePictureInPictureHandle(window.handle, retired.handle)
      )
    ) {
      return { state };
    }
    return { state: { ...state, retiredWindows: [...state.retiredWindows, retired] } };
  }
  const nextOperation = { ...operation, closePending: false };
  const next = { ...state, operation: nextOperation };
  const currentHandle = nextOperation.window?.handle ?? nextOperation.pendingNativeHandle;
  if (!currentHandle) return { state: next };
  if (!isSamePictureInPictureHandle(currentHandle, event.request.handle)) return beginClose(next);
  if (!nextOperation.window) {
    // The enter event preceded the request promise. Keep the lock until the request settles.
    return {
      state: {
        ...next,
        operation: {
          ...nextOperation,
          pendingNativeHandle: event.closed ? null : nextOperation.pendingNativeHandle,
        },
      },
    };
  }
  if (event.closed) return release(next, nextOperation);
  const currentOwner = !nextOperation.retired && next.context.owner === nextOperation.ticket.owner;
  const usable =
    currentOwner && (nextOperation.mode === "document" || nativeSourceReady(next, nextOperation));
  return {
    state: {
      ...next,
      operation: {
        ...nextOperation,
        status: usable ? "open" : "closeFailed",
        closingDeparture: null,
      },
      errorText: CLOSE_FAILED_TEXT,
    },
  };
};

export const transitionPictureInPicture = (
  previous: PictureInPictureControllerState,
  observation: PictureInPictureBrowserObservation
): PictureInPictureTransition => {
  const { event, context, capability, nativeReady, nativeAutoSupported } = observation;
  const state =
    context === previous.context &&
    (capability !== previous.capability ||
      nativeReady !== previous.nativeReady ||
      nativeAutoSupported !== previous.nativeAutoSupported)
      ? { ...previous, capability, nativeReady, nativeAutoSupported }
      : previous;
  switch (event.type) {
    case "context":
      return updateContext(state, observation);
    case "refresh":
      return state.context.owner === event.owner && state.context.video === event.video
        ? refresh(state)
        : { state };
    case "nativeSwitchExpired": {
      const operation = state.operation;
      if (operation?.switchingSource !== event.source || operation.status !== "open")
        return { state };
      return nativeSourceReady(state, operation) ? refresh(state) : beginClose(state);
    }
    case "visibility": {
      if (state.context.owner !== event.owner || state.visible === event.visible) return { state };
      const next = { ...state, visible: event.visible };
      return next.visible ? returnFromAway(next) : depart(next);
    }
    case "focus": {
      if (state.context.owner !== event.owner || state.focused === event.focused) return { state };
      const next = { ...state, focused: event.focused };
      if (!next.visible) return { state: next };
      return next.focused ? returnFromAway(next) : depart(next);
    }
    case "nativeMenu":
      return state.context.owner === event.owner &&
        state.context.video === event.video &&
        state.visible &&
        state.focused
        ? { state: { ...state, manualNativeEntryPending: true } }
        : { state };
    case "nativeMenuDismissed":
      return state.context.owner === event.owner && state.manualNativeEntryPending
        ? { state: { ...state, manualNativeEntryPending: false } }
        : { state };
    case "open":
      return startOpen(state, event.owner, event.origin);
    case "systemOpen":
      return startOpen(
        state,
        event.owner,
        event.reason === "useraction" ||
          (event.reason === undefined && state.visible && state.focused)
          ? "manual"
          : "auto"
      );
    case "nativeEntered":
      return nativeEntered(state, event.owner, event.handle, observation);
    case "opened":
      return opened(state, event.ticket, event.handle, observation);
    case "openRejected":
      return openRejected(state, event.request, observation);
    case "closeFinished":
      return closeFinished(state, event);
    case "windowClosed": {
      const operation = state.operation;
      return operation?.ticket === event.ticket &&
        operation.window &&
        isSamePictureInPictureHandle(operation.window.handle, event.handle)
        ? release(state, operation)
        : { state };
    }
    case "return":
      return currentPictureInPictureTicket(state) === event.ticket
        ? { ...beginClose(state), focus: event.ticket.owner }
        : { state };
    case "systemAction": {
      if (currentPictureInPictureTicket(state) !== event.ticket) return { state };
      if (event.action === "mic" || event.action === "camera") {
        const active =
          event.action === "mic" ? state.context.microphoneActive : state.context.cameraActive;
        return {
          state,
          action: { ticket: event.ticket, action: event.action, targetActive: !active },
        };
      }
      return { state, action: { ticket: event.ticket, action: event.action } };
    }
  }
};
