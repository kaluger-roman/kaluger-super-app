import { createEffect, createStore, sample } from "effector";

import * as callModel from "./call.model";
import type { CallAddress } from "./call.types";
import { toResumeParams } from "./callResume.helpers";
import * as callResumeModel from "./callResume.model";
import type { ResumeParams } from "./callResume.types";
import type { CallRole } from "./signaling.types";
import { sendOverTransport, toResumeMessage } from "./transport.helpers";

// A restored call whose new connection the peer has not heard of: written into a socket, a
// call_resume may still die with it, so only the server's call_restart_announced settles it.
const $unannouncedRestart = createStore<string | null>(null);
// Until that confirmation, or the loss of the socket that carries the call_resume, a further
// call_resume must not make the peer rebuild a second time.
const $restartInFlight = createStore<CallRole | null>(null);
export const $returnPending = createStore<CallAddress | null>(null);

export const sendResumeFx = createEffect((params: ResumeParams): ResumeParams => {
  const { callId, role, sessionRestart } = params;
  sendOverTransport(role, toResumeMessage(callId, sessionRestart));
  return params;
});

const resumeSent = sendResumeFx.doneData;

export const returned = sample({
  clock: callResumeModel.resumed,
  source: $returnPending,
  filter: (pending, callId) => pending?.callId === callId,
  fn: (_, callId) => callId,
});
export const returnedWithoutAcknowledgement = sample({
  clock: resumeSent,
  filter: ({ sessionRestart, awaitAcknowledgement }) => !sessionRestart && !awaitAcknowledgement,
  fn: ({ callId }) => callId,
});

sample({
  clock: callResumeModel.resumeDue,
  source: { unannouncedRestart: $unannouncedRestart, restartInFlight: $restartInFlight },
  fn: toResumeParams,
  target: sendResumeFx,
});
sample({
  clock: callModel.callRestored,
  filter: ({ snapshot }) => snapshot.status !== "ringing",
  fn: ({ snapshot }) => snapshot.callId,
  target: $unannouncedRestart,
});
sample({
  clock: sendResumeFx.done,
  filter: ({ result }) => result.sessionRestart,
  fn: ({ params }) => params.role,
  target: $restartInFlight,
});
sample({
  clock: [callModel.transportDisconnected, callResumeModel.transportStale],
  source: $restartInFlight,
  filter: (inFlight, lost) => inFlight === lost,
  fn: () => null,
  target: $restartInFlight,
});
sample({
  clock: callResumeModel.restartAnnounced,
  source: $unannouncedRestart,
  filter: (unannounced, callId) => unannounced === callId,
  fn: () => null,
  target: [$unannouncedRestart, $restartInFlight],
});
sample({
  clock: [callModel.callRestored, callModel.callTerminated],
  fn: () => null,
  target: $restartInFlight,
});
sample({ clock: callModel.callTerminated, fn: () => null, target: $unannouncedRestart });

// The replacement socket can relay offers before the server has sent its call_state. Wait for
// the return from the moment the old socket is lost, even when the new one is already open.
sample({
  clock: [callModel.transportDisconnected, callResumeModel.transportStale],
  source: callModel.$callAddress,
  filter: (address, role) => address?.role === role,
  fn: (address) => address,
  target: $returnPending,
});
sample({
  clock: resumeSent,
  filter: ({ sessionRestart, awaitAcknowledgement }) =>
    !sessionRestart && awaitAcknowledgement === true,
  fn: ({ callId, role }): CallAddress => ({ callId, role }),
  target: $returnPending,
});
const peerRebuildRequested = sample({
  clock: callResumeModel.peerResumed,
  source: $returnPending,
  filter: (pending, { callId, sessionRestart }) => sessionRestart && pending?.callId === callId,
});
sample({
  clock: [returned, returnedWithoutAcknowledgement, peerRebuildRequested, callModel.callTerminated],
  fn: () => null,
  target: $returnPending,
});
sample({
  clock: callResumeModel.restartAnnounced,
  source: $returnPending,
  filter: (pending, callId) => pending?.callId === callId,
  fn: () => null,
  target: $returnPending,
});
