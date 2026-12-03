import { createEffect, createEvent, createStore, sample } from "effector";

import { userModel } from "@entities";
import { extractAxiosError, paymentReceiptsApi, toDateKey } from "@shared";
import type { PaymentCandidateMode, PaymentCandidatesPage } from "@shared";

import type { CandidateRequest, PaymentCandidateContext } from "./paymentCandidates.types";

export const $candidateMode = createStore<PaymentCandidateMode>("before");
export const $candidateMonth = createStore("");
export const $candidatePage = createStore<PaymentCandidatesPage | null>(null);
export const $candidateError = createStore<string | null>(null);
const $context = createStore<PaymentCandidateContext | null>(null);
const $requestVersion = createStore(0);
const $lastFirstRequest = createStore<CandidateRequest | null>(null);

export const candidatePickerOpened = createEvent<PaymentCandidateContext>();
export const candidatePickerClosed = createEvent();
export const candidateModeChanged = createEvent<PaymentCandidateMode>();
export const candidateMonthChanged = createEvent<string>();
export const candidateLoadMoreRequested = createEvent();
export const candidatesRetryRequested = createEvent();

export const loadCandidatesFx = createEffect(({ query }: CandidateRequest) =>
  paymentReceiptsApi.getCandidates(query)
);
export const loadMoreCandidatesFx = createEffect(({ query }: CandidateRequest) =>
  paymentReceiptsApi.getCandidates(query)
);

sample({ clock: candidatePickerOpened, target: $context });
sample({
  clock: candidatePickerOpened,
  fn: ({ reference }) => toDateKey(reference).slice(0, 7),
  target: $candidateMonth,
});

const startRequest = sample({
  clock: candidatePickerOpened,
  source: $requestVersion,
  fn: (version, context): CandidateRequest => ({
    query: { ...context, mode: "before" },
    version: version + 1,
    tryLater: true,
  }),
});

const modeRequest = sample({
  clock: candidateModeChanged,
  source: { context: $context, month: $candidateMonth, version: $requestVersion },
  filter: ({ context }) => context !== null,
  fn: ({ context, month, version }, mode): CandidateRequest => ({
    query: { ...context!, mode, ...(mode === "month" ? { month } : {}) },
    version: version + 1,
  }),
});

const monthRequest = sample({
  clock: candidateMonthChanged,
  source: { context: $context, version: $requestVersion },
  filter: ({ context }) => context !== null,
  fn: ({ context, version }, month): CandidateRequest => ({
    query: { ...context!, mode: "month", month },
    version: version + 1,
  }),
});

sample({ clock: candidateMonthChanged, target: $candidateMonth });

const retryFirstRequest = sample({
  clock: candidatesRetryRequested,
  source: { page: $candidatePage, request: $lastFirstRequest },
  filter: ({ page, request }) => page === null && request !== null,
  fn: ({ request }): CandidateRequest => ({ ...request!, version: request!.version + 1 }),
});

const firstRequest = sample({
  clock: [startRequest, modeRequest, monthRequest, retryFirstRequest],
});
sample({ clock: firstRequest, target: $lastFirstRequest });
sample({ clock: firstRequest, fn: ({ version }) => version, target: $requestVersion });
sample({ clock: firstRequest, fn: ({ query }) => query.mode, target: $candidateMode });
sample({ clock: firstRequest, fn: () => null, target: [$candidatePage, $candidateError] });
sample({ clock: firstRequest, target: loadCandidatesFx });

const firstLoaded = sample({
  clock: loadCandidatesFx.done,
  source: $requestVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, payload) => payload,
});

sample({
  clock: firstLoaded,
  filter: ({ params, result }) => Boolean(params.tryLater && result.total === 0),
  fn: (): PaymentCandidateMode => "after",
  target: candidateModeChanged,
});

sample({
  clock: firstLoaded,
  filter: ({ params, result }) => !params.tryLater || result.total > 0,
  fn: ({ result }) => result,
  target: $candidatePage,
});

sample({
  clock: candidateLoadMoreRequested,
  source: {
    context: $context,
    page: $candidatePage,
    month: $candidateMonth,
    mode: $candidateMode,
    version: $requestVersion,
    pending: loadMoreCandidatesFx.pending,
    initialPending: loadCandidatesFx.pending,
  },
  filter: ({ context, page, pending, initialPending }) =>
    Boolean(context && page?.nextCursor && !pending && !initialPending),
  fn: ({ context, page, month, mode, version }): CandidateRequest => ({
    query: {
      ...context!,
      mode,
      ...(mode === "month" ? { month } : {}),
      cursor: page?.nextCursor ?? undefined,
    },
    version,
  }),
  target: loadMoreCandidatesFx,
});

sample({
  clock: loadMoreCandidatesFx.done,
  source: { version: $requestVersion, page: $candidatePage },
  filter: ({ version, page }, { params }) => version === params.version && page !== null,
  fn: ({ page }, { result }) => ({
    ...result,
    lessons: [...(page?.lessons ?? []), ...result.lessons],
  }),
  target: $candidatePage,
});

sample({
  clock: [loadCandidatesFx.fail, loadMoreCandidatesFx.fail],
  source: $requestVersion,
  filter: (version, { params }) => version === params.version,
  fn: (_, { error }) => extractAxiosError(error, "Не удалось загрузить уроки"),
  target: $candidateError,
});

sample({
  clock: [loadCandidatesFx, loadMoreCandidatesFx],
  fn: () => null,
  target: $candidateError,
});

sample({
  clock: candidatesRetryRequested,
  source: $candidatePage,
  filter: (page) => page !== null,
  target: candidateLoadMoreRequested,
});

const pickerReset = [candidatePickerClosed, userModel.logoutUser, userModel.tutorSessionCleared];
sample({
  clock: pickerReset,
  fn: () => null,
  target: [$context, $candidatePage, $candidateError, $lastFirstRequest],
});
sample({
  clock: pickerReset,
  source: $requestVersion,
  fn: (version) => version + 1,
  target: $requestVersion,
});
