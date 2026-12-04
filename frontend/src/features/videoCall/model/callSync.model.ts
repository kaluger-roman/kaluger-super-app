import { createEffect, createEvent, createStore, sample } from "effector";

import * as callModel from "./call.model";
import { CALL_ROLES } from "./callPresence.constants";
import * as callPresenceModel from "./callPresence.model";
import * as callResumeModel from "./callResume.model";
import { requestCallSync, toReadySync, withoutRole, withRoles } from "./callSync.helpers";
import * as callSyncReplyModel from "./callSyncReply.model";
import type { CallRole } from "./signaling.types";

// Roles whose call_state has not come yet: until it does, this page does not know their call.
export const $syncPendingRoles = createStore<CallRole[]>([]);

// Asks the server what became of the call (call_sync → call_state) on the sockets of these roles.
export const syncRequested = createEvent<readonly CallRole[]>();
export const syncCallFx = createEffect(requestCallSync);

sample({ clock: syncRequested, target: syncCallFx });
sample({
  clock: syncCallFx.doneData,
  source: $syncPendingRoles,
  fn: withRoles,
  target: $syncPendingRoles,
});
sample({
  clock: callResumeModel.callStateReceived,
  source: $syncPendingRoles,
  fn: (pending, { role }) => withoutRole(pending, role),
  target: $syncPendingRoles,
});
// A dead socket never answers; the next one asks again.
sample({
  clock: callModel.transportDisconnected,
  source: $syncPendingRoles,
  fn: withoutRole,
  target: $syncPendingRoles,
});
sample({
  clock: callResumeModel.transportStale,
  source: $syncPendingRoles,
  fn: withoutRole,
  target: $syncPendingRoles,
});
sample({
  clock: callPresenceModel.$isVisible.updates,
  filter: (visible) => visible,
  fn: () => CALL_ROLES,
  target: syncRequested,
});
sample({
  clock: sample({
    clock: callPresenceModel.transportReady,
    source: { visible: callPresenceModel.$isVisible, role: callModel.$callRole },
    fn: toReadySync,
  }),
  filter: (roles): roles is CallRole[] => roles !== null,
  target: syncRequested,
});

callSyncReplyModel.attachCallSyncReplyChecks(syncCallFx.doneData);
