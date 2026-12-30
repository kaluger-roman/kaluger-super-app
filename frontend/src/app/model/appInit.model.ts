import { combine, createStore, createEvent, createEffect, sample } from "effector";

import {
  articleModel,
  lessonModel,
  newsReadModel,
  notificationsModel,
  studentModel,
  studentUserModel,
  userModel,
} from "@entities";
import { callNotificationsModel } from "@features/callNotifications";
import { callNotificationOpenModel, callPresenceModel } from "@features/videoCall";
import {
  browserSessionModel,
  isIos,
  isInStandaloneMode,
  isNewsArticlePath,
  navigate,
} from "@shared";

import type {
  InitializeAppParams,
  BeforeInstallPromptEvent,
  NewsNotificationClick,
} from "./appInit.types";

export const initializeApp = createEvent<InitializeAppParams>();
export const appBootedUnauthenticated = createEvent();

// Effects
// Awaits the effects themselves, not the loadStudents/loadUpcomingLessons
// events: an event call resolves instantly, which flipped $appInitialized
// before the data landed and stacked the route-chunk and $isBlocking
// backdrops on top of each other at startup.
export const initializeAppFx = createEffect(
  async ({ onlyUnpaid = false, onlyWithoutHomework = false }: InitializeAppParams) =>
    Promise.all([
      studentModel.loadActiveStudentsFx(),
      studentModel.loadArchivedStudentsFx(),
      lessonModel.loadUpcomingLessonsFx({ onlyUnpaid, onlyWithoutHomework }),
    ])
);

export const registerServiceWorkerFx = createEffect(async () => {
  if (!("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register("/push-sw.js?news=1");
    return registration;
  } catch (error) {
    console.error("Service worker registration failed:", error);
    return null;
  }
});

// Stores
export const $appInitialized = createStore(false);

export const $appInitializing = initializeAppFx.pending;

// PWA resume — refresh data when app returns to foreground
export const appResumed = createEvent();
// The page was shown or hidden (minimized, another app, screen lock).
export const appVisibilityChanged = createEvent<boolean>();
export const serviceWorkerMessaged = createEvent<unknown>();
export const newsNotificationClicked = createEvent<NewsNotificationClick>();
const openNewsFx = createEffect(({ url, port }: NewsNotificationClick) => {
  navigate(url);
  port.postMessage("opened");
});

// Online/offline detection
export const onlineStatusChanged = createEvent<boolean>();

export const $isOnline = createStore(typeof navigator !== "undefined" ? navigator.onLine : true);

export const wentOnline = sample({
  clock: onlineStatusChanged,
  filter: Boolean,
  fn: () => undefined,
});

// PWA install prompt
export const installPromptCaptured = createEvent<BeforeInstallPromptEvent>();
export const installPromptDismissed = createEvent();

export const $installPrompt = createStore<BeforeInstallPromptEvent | null>(null);
export const $showInstallBanner = createStore(false);

export const $showIosInstallHint = createStore(isIos() && !isInStandaloneMode());
export const iosInstallHintDismissed = createEvent();
// The student cabinet carries its own install instruction (call notifications): one on screen.
export const $isIosInstallHintVisible = combine(
  $showIosInstallHint,
  callNotificationsModel.$isInstallInstructionShown,
  (requested, shownByCabinet) => requested && !shownByCabinet
);

// Connect events
sample({
  clock: initializeApp,
  target: initializeAppFx,
});

sample({
  clock: [
    initializeAppFx.finally,
    appBootedUnauthenticated,
    userModel.getProfileFx.fail,
    studentUserModel.getCurrentStudentFx.finally,
  ],
  fn: () => true,
  target: $appInitialized,
});

// Register service worker on app init. `finally`, not `doneData`: now that
// initializeAppFx really awaits boot requests it can fail, and a failed
// lessons/students fetch must not skip SW registration or the news check.
sample({
  clock: initializeAppFx.finally,
  target: registerServiceWorkerFx,
});

// Forward SW registration to notifications model
sample({
  clock: registerServiceWorkerFx.doneData,
  target: notificationsModel.serviceWorkerRegistered,
});

// Load VAPID key and settings for authenticated users after SW registration
sample({
  clock: registerServiceWorkerFx.doneData,
  source: userModel.$isAuthenticated,
  filter: (isAuthenticated) => isAuthenticated,
  target: [
    notificationsModel.loadVapidKeyFx,
    notificationsModel.loadSettings,
    notificationsModel.readPushPermissionFx,
  ],
});

// A student gets call notifications (US4): the worker and the server keys once signed in.
sample({
  clock: studentUserModel.$isStudentAuthenticated.updates,
  filter: Boolean,
  fn: () => undefined,
  target: registerServiceWorkerFx,
});

sample({
  clock: registerServiceWorkerFx.doneData,
  source: studentUserModel.$isStudentAuthenticated,
  filter: Boolean,
  fn: () => undefined,
  target: notificationsModel.loadVapidKeyFx,
});

// Check unread news only for authenticated users
sample({
  clock: initializeAppFx.finally,
  source: userModel.$isAuthenticated,
  filter: (isAuthenticated) => isAuthenticated,
  target: newsReadModel.checkUnread,
});

sample({ clock: appVisibilityChanged, target: callPresenceModel.visibilityChanged });
sample({
  clock: newsNotificationClicked,
  source: studentUserModel.$isStudentAuthenticated,
  filter: (student, { url }) => !student && isNewsArticlePath(url),
  fn: (_, message) => message,
  target: openNewsFx,
});

sample({
  clock: serviceWorkerMessaged,
  target: callNotificationOpenModel.serviceWorkerMessageReceived,
});

// Opened from an incoming call notification (`?call=`): read once the session is known, before
// its sockets connect and the server describes the call.
sample({
  clock: [userModel.tutorProfileLoaded, studentUserModel.studentProfileLoaded],
  fn: () => undefined,
  target: callNotificationOpenModel.readCallIdFromUrlFx,
});

// Online/offline status
sample({
  clock: onlineStatusChanged,
  target: $isOnline,
});

// PWA install prompt
sample({
  clock: installPromptCaptured,
  target: $installPrompt,
});

sample({
  clock: installPromptCaptured,
  fn: () => true,
  target: $showInstallBanner,
});

sample({
  clock: installPromptDismissed,
  fn: () => false,
  target: $showInstallBanner,
});

sample({
  clock: iosInstallHintDismissed,
  fn: () => false,
  target: $showIosInstallHint,
});

// Refresh data when PWA resumes from background
sample({
  clock: appResumed,
  source: userModel.$isAuthenticated,
  filter: (isAuthenticated) => isAuthenticated,
  target: initializeAppFx.prepend(() => ({})),
});

sample({
  clock: appResumed,
  source: userModel.$isAuthenticated,
  filter: (isAuthenticated) => isAuthenticated,
  target: [
    notificationsModel.loadSettings,
    notificationsModel.readPushPermissionFx,
    newsReadModel.checkUnread,
    newsReadModel.refreshRequested,
    articleModel.refreshArticle,
  ],
});

sample({
  clock: browserSessionModel.signedIn,
  filter: (signIn) => signIn.role === "tutor" && signIn.flow === "login",
  fn: (): InitializeAppParams => ({}),
  target: initializeApp,
});

sample({
  clock: userModel.tutorProfileLoaded,
  fn: (): InitializeAppParams => ({}),
  target: initializeApp,
});

sample({
  clock: userModel.getProfileFx.doneData,
  filter: (user) => user === null,
  fn: () => true,
  target: $appInitialized,
});
