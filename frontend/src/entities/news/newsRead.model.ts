import { attach, createEffect, createEvent, createStore, merge, sample } from "effector";

import { browserSessionModel, newsApi } from "@shared";

import type { ReadRequest } from "./news.types";

const sessionChanged = browserSessionModel.$tutorSessionId.updates;
export const $hasUnread = createStore(false).reset(
  sessionChanged,
  browserSessionModel.sessionEnded
);
export const $checkFailed = createStore(false).reset(
  sessionChanged,
  browserSessionModel.sessionEnded
);
export const $readError = createStore<"all" | "article" | null>(null);
const $pendingCheck = createStore<object | null>(null);
const $pendingWrites = createStore<ReadRequest[]>([]);
export const $saving = $pendingWrites.map((requests) => requests.length > 0);
const $visibleWrite = createStore<ReadRequest | null>(null);

export const checkUnread = createEvent();
export const checkUnreadManually = createEvent();
export const feedCountReceived = createEvent<number>();
export const markAllRead = createEvent();
export const markArticleRead = createEvent<string>();
export const articleReadConfirmed = createEvent<string>();
export const pageLeft = createEvent();
export const refreshRequested = createEvent();

export const checkUnreadFx = createEffect((_: object) => newsApi.hasUnread());
export const checkUnreadManualFx = attach({ effect: checkUnreadFx });
export const saveReadFx = createEffect(({ id }: ReadRequest) =>
  id === null ? newsApi.markRead() : newsApi.markArticleRead(id)
);

const reset = [sessionChanged, browserSessionModel.sessionEnded];
$pendingCheck.reset(...reset, feedCountReceived);
$pendingWrites.reset(...reset);
$visibleWrite.reset(...reset, pageLeft);
$readError.reset(...reset, pageLeft);
const visibleReadConfirmed = sample({
  clock: articleReadConfirmed,
  source: $visibleWrite,
  filter: (visible, id) => visible?.id === id,
});
$visibleWrite.reset(visibleReadConfirmed);
$readError.reset(visibleReadConfirmed);

sample({ clock: checkUnread, fn: () => ({}), target: checkUnreadFx });
sample({ clock: checkUnreadManually, fn: () => ({}), target: checkUnreadManualFx });
sample({ clock: checkUnreadFx, target: $pendingCheck });
const badgeLoaded = sample({
  clock: checkUnreadFx.done,
  source: $pendingCheck,
  filter: (pending, { params }) => pending === params,
  fn: (_, { result }) => result.hasUnread,
});
sample({
  clock: checkUnreadFx.fail,
  source: $pendingCheck,
  filter: (pending, { params }) => pending === params,
  fn: () => true,
  target: $checkFailed,
});
sample({ clock: badgeLoaded, target: $hasUnread });
sample({ clock: feedCountReceived, fn: (count) => count > 0, target: $hasUnread });
$checkFailed.reset(badgeLoaded, feedCountReceived);

const readRequested = merge([
  markAllRead.map((): ReadRequest => ({ id: null })),
  markArticleRead.map((id): ReadRequest => ({ id })),
]);
sample({ clock: readRequested, target: $visibleWrite });
$readError.reset(readRequested);
sample({
  clock: readRequested,
  source: $pendingWrites,
  filter: (pending, request) => !pending.some(({ id }) => id === request.id),
  fn: (_, request) => request,
  target: saveReadFx,
});
sample({
  clock: saveReadFx,
  source: $pendingWrites,
  fn: (pending, request) => [...pending, request],
  target: $pendingWrites,
});

// A successful write refreshes the current session even after navigation to another article.
const writeSettled = sample({
  clock: saveReadFx.finally,
  source: $pendingWrites,
  filter: (pending, { params }) => pending.includes(params),
  fn: (_, outcome) => outcome,
});
sample({
  clock: writeSettled,
  source: $pendingWrites,
  fn: (pending, { params }) => pending.filter((request) => request !== params),
  target: $pendingWrites,
});
export const readSaved = sample({
  clock: writeSettled,
  filter: ({ status }) => status === "done",
  fn: ({ params }) => params,
});
sample({ clock: readSaved, fn: () => undefined, target: [checkUnread, refreshRequested] });
sample({
  clock: writeSettled,
  source: $visibleWrite,
  filter: (visible, { status, params }) => status === "fail" && visible?.id === params.id,
  fn: (_, { params }): "all" | "article" => (params.id === null ? "all" : "article"),
  target: $readError,
});
