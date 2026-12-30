import { createEffect, createEvent, createStore, sample } from "effector";
import { createGate } from "effector-react";

import { browserSessionModel, isNewsArticlePath, newsApi } from "@shared";
import type { NewsArticleData } from "@shared";

import type { ArticleRequest } from "./news.types";
import * as newsReadModel from "./newsRead.model";

export const ArticleGate = createGate<ArticleRequest>();
export const ArticleShownGate = createGate<ArticleRequest>();

const reset = [
  ArticleGate.close,
  browserSessionModel.sessionEnded,
  browserSessionModel.$tutorSessionId.updates,
];
const $request = createStore<ArticleRequest | null>(null).reset(...reset);
export const $article = createStore<NewsArticleData | null>(null).reset(...reset);
export const $error = createStore<"missing" | "failure" | null>(null).reset(...reset);
export const $isArticleLoading = $request.map(
  (request) => !!request && (!request.background || request.manual === true)
);
export const $refreshFailed = createStore(false).reset(...reset);

export const retry = createEvent();
export const refreshArticle = createEvent();
export const refreshArticleManually = createEvent();
export const retryRead = createEvent();

export const loadArticleFx = createEffect(({ id }: ArticleRequest) => newsApi.getArticle(id));

sample({
  clock: [ArticleGate.open, retry],
  source: ArticleGate.state,
  filter: ({ id }) => !!id && isNewsArticlePath(`/news/${id}`),
  fn: ({ id }) => ({ id }),
  target: loadArticleFx,
});
sample({
  clock: ArticleGate.open,
  filter: ({ id }) => !isNewsArticlePath(`/news/${id}`),
  fn: () => "missing" as const,
  target: $error,
});
sample({
  clock: [refreshArticle.map(() => false), refreshArticleManually.map(() => true)],
  source: { route: ArticleGate.state, opened: ArticleGate.status, article: $article },
  filter: ({ opened, route }) => opened && isNewsArticlePath(`/news/${route.id}`),
  fn: ({ route, article }, manual): ArticleRequest => ({
    id: route.id,
    background: !!article,
    ...(manual && { manual: true }),
  }),
  target: loadArticleFx,
});
sample({ clock: loadArticleFx, target: $request });
const foregroundLoad = sample({ clock: loadArticleFx, filter: ({ background }) => !background });
$article.reset(foregroundLoad);
$error.reset(foregroundLoad);
$refreshFailed.reset(loadArticleFx);
const received = sample({
  clock: loadArticleFx.done,
  source: $request,
  filter: (request, { params }) => request === params,
  fn: (_, { result }) => result,
});
const failed = sample({
  clock: loadArticleFx.fail,
  source: $request,
  filter: (request, { params }) => request === params,
  fn: (_, { error, params }) => ({
    kind:
      (error as { response?: { status?: number } })?.response?.status === 404
        ? ("missing" as const)
        : ("failure" as const),
    background: params.background,
  }),
});
$request.reset(received, failed);
$error.reset(received);
sample({ clock: received, target: $article });
sample({
  clock: received,
  filter: ({ unread }) => !unread,
  fn: ({ id }) => id,
  target: newsReadModel.articleReadConfirmed,
});
sample({
  clock: failed,
  filter: ({ kind, background }) => !background || kind === "missing",
  fn: ({ kind }) => kind,
  target: $error,
});
sample({
  clock: failed,
  filter: ({ kind, background }) => !!background && kind === "failure",
  fn: () => true,
  target: $refreshFailed,
});
sample({
  clock: [ArticleShownGate.open, retryRead],
  source: { article: $article, shown: ArticleShownGate.state },
  filter: ({ article, shown }) => !!article?.unread && article.id === shown.id,
  fn: ({ shown }) => shown.id,
  target: newsReadModel.markArticleRead,
});
sample({ clock: ArticleGate.close, fn: () => undefined, target: newsReadModel.pageLeft });
