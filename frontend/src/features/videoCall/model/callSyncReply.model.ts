import { createStore, sample } from "effector";
import type { Event } from "effector";
import { delay } from "patronum";

import * as callModel from "./call.model";
import * as callNotificationOpenModel from "./callNotificationOpen.model";
import { CALL_ROLES } from "./callPresence.constants";
import * as callPresenceModel from "./callPresence.model";
import * as callResumeModel from "./callResume.model";
import { CALL_STATE_REPLY_TIMEOUT_MS } from "./callSync.constants";
import { toReplyCheck } from "./callSync.helpers";
import type { ReplyCheck } from "./callSync.types";
import type { CallRole } from "./signaling.types";

export const attachCallSyncReplyChecks = (syncSucceeded: Event<CallRole[]>): void => {
  // Each transport has its own reply deadline. Registering one cannot cancel the other's timer.
  CALL_ROLES.forEach((role) => {
    const $generation = createStore(0);
    const $awaitingReply = createStore(false);
    const replyCheck = sample({
      clock: syncSucceeded,
      source: {
        role: callModel.$callRole,
        notification: callNotificationOpenModel.$pendingNotificationCallId,
        recipient: callNotificationOpenModel.$pendingNotificationRecipient,
        generation: $generation,
      },
      fn: toReplyCheck,
    });
    const started = sample({
      clock: replyCheck,
      filter: (check): check is ReplyCheck => check !== null && check.roles.includes(role),
    });
    sample({ clock: started, fn: ({ generation }) => generation, target: $generation });
    sample({ clock: started, fn: () => true, target: $awaitingReply });
    sample({
      clock: callResumeModel.callStateReceived,
      filter: (state) => state.role === role,
      fn: () => false,
      target: $awaitingReply,
    });
    sample({
      clock: callPresenceModel.transportReady,
      filter: (readyRole) => readyRole === role,
      fn: () => false,
      target: $awaitingReply,
    });
    const expired = sample({
      clock: delay({ source: started, timeout: CALL_STATE_REPLY_TIMEOUT_MS }),
      source: { awaiting: $awaitingReply, generation: $generation },
      filter: ({ awaiting, generation }, check) => awaiting && generation === check.generation,
    });
    sample({ clock: expired, fn: () => role, target: callResumeModel.transportStale });
    sample({ clock: expired, fn: () => false, target: $awaitingReply });
    sample({
      clock: callModel.callTerminated,
      source: callNotificationOpenModel.$pendingNotificationCallId,
      filter: (pending) => pending === null,
      fn: () => false,
      target: $awaitingReply,
    });
  });
};
