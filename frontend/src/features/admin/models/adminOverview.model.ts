import { combine, createStore, createEvent, createEffect, merge, sample } from "effector";
import { createGate } from "effector-react";
import { delay, interval } from "patronum";

import { adminApiMethods, notificationsModel } from "@shared";
import type { AdminOverviewResponse } from "@shared";

import * as adminAuthModel from "./adminAuth.model";
import { OVERVIEW_REFRESH_INTERVAL_MS } from "./adminData.constants";

// Gates
export const AdminPageGate = createGate();
export const AdminOverviewGate = createGate();

export const $overview = createStore<AdminOverviewResponse | null>(null);
export const overviewRequested = createEvent();

const fetchOverview = async (): Promise<AdminOverviewResponse> => {
  const startedAt = performance.now();
  const overview = await adminApiMethods.getOverview();
  const { turnStatus } = overview;
  if (!turnStatus) return overview;
  const validForMs = turnStatus.validForMs - (performance.now() - startedAt);
  return { ...overview, turnStatus: validForMs > 0 ? { ...turnStatus, validForMs } : null };
};

export const getOverviewFx = createEffect(fetchOverview);
const refreshOverviewFx = createEffect((_token: string) => fetchOverview());
const $refreshingToken = createStore<string | null>(null);

const $loadableOverviewToken = combine(
  adminAuthModel.$adminToken,
  getOverviewFx.pending,
  $refreshingToken,
  (token, loading, refreshingToken) => (loading || token === refreshingToken ? null : token)
);
const $hasOverview = $overview.map(Boolean);
const { tick: overviewRefreshTick } = interval({
  timeout: OVERVIEW_REFRESH_INTERVAL_MS,
  start: AdminOverviewGate.open,
  stop: AdminOverviewGate.close,
});

const emptyOverviewOpened = sample({
  clock: AdminOverviewGate.open,
  filter: $hasOverview.map((hasOverview) => !hasOverview),
});
const loadedOverviewOpened = sample({ clock: AdminOverviewGate.open, filter: $hasOverview });

sample({
  clock: [AdminPageGate.open, adminAuthModel.loginFx.done, overviewRequested, emptyOverviewOpened],
  source: $loadableOverviewToken,
  filter: Boolean,
  fn: () => undefined,
  target: getOverviewFx,
});

sample({
  clock: [overviewRefreshTick, loadedOverviewOpened],
  source: $loadableOverviewToken,
  filter: (token): token is string => token !== null,
  target: refreshOverviewFx,
});

sample({ clock: refreshOverviewFx, target: $refreshingToken });
sample({
  clock: refreshOverviewFx.finally,
  source: $refreshingToken,
  filter: (token, { params }) => token === params,
  fn: () => null,
  target: $refreshingToken,
});

const currentRefreshLoaded = sample({
  clock: refreshOverviewFx.done,
  source: adminAuthModel.$adminToken,
  filter: (token, { params }) => token === params,
  fn: (_, { result }) => result,
});
const currentRefreshFailed = sample({
  clock: refreshOverviewFx.fail,
  source: adminAuthModel.$adminToken,
  filter: (token, { params }) => token === params,
  fn: (_, { error }) => error,
});

const overviewLoaded = merge([getOverviewFx.doneData, currentRefreshLoaded]);
sample({
  clock: overviewLoaded,
  target: $overview,
});
sample({
  clock: adminAuthModel.$adminToken.updates,
  fn: () => null,
  target: $overview,
});

const turnStatusLoaded = overviewLoaded
  .map(({ turnStatus }) => turnStatus)
  .filter({
    fn: (status): status is NonNullable<typeof status> => status != null,
  });
const turnStatusExpired = delay({
  source: turnStatusLoaded,
  timeout: ({ validForMs }) => validForMs,
});
sample({
  clock: turnStatusExpired,
  source: $overview,
  filter: (overview, status) => overview?.turnStatus === status,
  fn: (overview) => overview && { ...overview, turnStatus: null },
  target: $overview,
});

sample({
  clock: [getOverviewFx.failData, currentRefreshFailed],
  source: $overview,
  filter: Boolean,
  fn: (overview) => ({ ...overview, turnStatus: null }),
  target: $overview,
});

sample({
  clock: getOverviewFx.failData,
  fn: () => "Ошибка загрузки обзора системы",
  target: notificationsModel.showErrorEvent,
});
