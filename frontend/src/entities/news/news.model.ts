import { combine, createEffect, createEvent, createStore, sample } from "effector";
import { createGate } from "effector-react";

import type { NewsListResponse } from "@shared";
import { browserSessionModel, newsApi } from "@shared";

import type { FeedRequest } from "./news.types";
import * as newsReadModel from "./newsRead.model";

export const NewsPageGate = createGate<FeedRequest>();

const reset = [
  NewsPageGate.close,
  browserSessionModel.$tutorSessionId.updates,
  browserSessionModel.sessionEnded,
];
const $request = createStore<FeedRequest | null>(null).reset(...reset);
export const $feed = createStore<NewsListResponse | null>(null).reset(...reset);
export const $loadFailed = createStore(false).reset(...reset);
export const $isNewsLoading = combine($request, $feed, (request, feed) => !!request && !feed);
export const $requestedPage = NewsPageGate.state.map(({ page }) => page ?? null);

export const retry = createEvent();
const pageOpened = createEvent<FeedRequest>();

export const loadNewsFx = createEffect(({ page }: FeedRequest) => newsApi.getAll(page, 12));

sample({
  clock: $requestedPage.updates,
  source: $feed,
  filter: (feed, page) => !!page && String(feed?.pagination.page) !== page,
  fn: (_, page) => ({ page }),
  target: pageOpened,
});
sample({ clock: pageOpened, target: loadNewsFx });
$feed.reset(pageOpened);
sample({
  clock: [retry, newsReadModel.refreshRequested],
  source: $requestedPage,
  filter: Boolean,
  fn: (page) => ({ page }),
  target: loadNewsFx,
});
sample({ clock: loadNewsFx, target: $request });
$loadFailed.reset(loadNewsFx);
const received = sample({
  clock: loadNewsFx.done,
  source: $request,
  filter: (request, { params }) => request === params,
  fn: (_, { result }) => result,
});
const failed = sample({
  clock: loadNewsFx.fail,
  source: $request,
  filter: (request, { params }) => request === params,
  fn: () => true,
});
$request.reset(received, failed);
sample({ clock: received, target: $feed });
sample({
  clock: received,
  fn: (feed) => feed.unreadCount,
  target: newsReadModel.feedCountReceived,
});
sample({ clock: failed, target: $loadFailed });
sample({ clock: NewsPageGate.close, fn: () => undefined, target: newsReadModel.pageLeft });
