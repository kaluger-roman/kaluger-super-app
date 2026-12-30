import { combine, createEffect, createEvent, createStore, sample, scopeBind } from "effector";

import { notificationsModel } from "@shared";

import { SCREEN_SHARE_FAILED_TEXT } from "./call.constants";
import { hasCallId, isPickerDismissed } from "./call.helpers";
import * as callModel from "./call.model";
import * as currentCallModel from "./currentCall.model";
import { pickScreen } from "./screenShare.helpers";
import type { ScreenSelection } from "./webrtc.types";

export const $waitingSelection = createStore<ScreenSelection | null>(null);
export const toggleRequested = createEvent<{ callId: string | null; waiting: boolean }>();
const cancelRequested = createEvent();
const selectionEnded = createEvent<ScreenSelection>();

// Pick in the opener's click task, but keep the result until the peer actually reports its media.
export const pickScreenFx = createEffect(async (callId: string) => {
  const selection = await pickScreen(callId);
  if (selection) {
    const ended = scopeBind(selectionEnded, { safe: true });
    selection.track.addEventListener("ended", () => ended(selection), { once: true });
    if (selection.track.readyState === "ended") {
      selection.stream.getTracks().forEach((track) => track.stop());
      return null;
    }
  }
  return selection;
});

const discardSelectionFx = createEffect(({ stream }: ScreenSelection) => {
  stream.getTracks().forEach((track) => track.stop());
});

sample({
  clock: toggleRequested,
  filter: ({ waiting }) => waiting,
  fn: () => undefined,
  target: cancelRequested,
});
const pickRequested = sample({
  clock: toggleRequested,
  filter: ({ waiting }) => !waiting,
  fn: ({ callId }) => callId,
});
sample({ clock: pickRequested, filter: hasCallId, target: pickScreenFx });
sample({
  clock: currentCallModel.forCurrentCall(pickScreenFx.fail, ({ params }) => params),
  filter: ({ error }) => !isPickerDismissed(error),
  fn: () => SCREEN_SHARE_FAILED_TEXT,
  target: [notificationsModel.showErrorEvent, callModel.$screenShareError],
});
sample({ clock: pickScreenFx, fn: () => null, target: callModel.$screenShareError });

const picked = sample({
  clock: pickScreenFx.doneData,
  filter: (selection): selection is ScreenSelection => selection !== null,
});
sample({
  clock: picked,
  source: callModel.$callId,
  filter: (callId, selection) => callId === selection.callId,
  fn: (_, selection) => selection,
  target: $waitingSelection,
});
sample({
  clock: picked,
  source: callModel.$callId,
  filter: (callId, selection) => callId !== selection.callId,
  fn: (_, selection) => selection,
  target: discardSelectionFx,
});

const $readySelection = combine(
  {
    selection: $waitingSelection,
    received: callModel.$peerMediaReceived,
    peer: callModel.$peerMediaState,
  },
  ({ selection, received, peer }) => (selection && received ? { selection, peer } : null)
);
export const ready = sample({
  clock: $readySelection.updates,
  filter: (selection): selection is NonNullable<typeof selection> => selection !== null,
});

const canceled = sample({
  clock: [cancelRequested, callModel.callTerminated],
  source: $waitingSelection,
  filter: (selection): selection is ScreenSelection => selection !== null,
});
const ended = sample({
  clock: selectionEnded,
  source: $waitingSelection,
  filter: (selection, endedSelection) => selection === endedSelection,
  fn: (_, endedSelection) => endedSelection,
});
sample({ clock: [canceled, ended], target: discardSelectionFx });
sample({ clock: [ready, canceled, ended], fn: () => null, target: $waitingSelection });
