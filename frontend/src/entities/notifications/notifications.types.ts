import type { ReminderSettingsResponse } from "@shared";

export type ReminderSettings = ReminderSettingsResponse;

export type PushPermissionState = "default" | "granted" | "denied";

export type SubscribePushParams = {
  vapidKey: string;
  registration: ServiceWorkerRegistration;
  mayPrompt?: boolean;
  controller?: AbortController;
};

export type AutoSubscribePushParams = SubscribePushParams & {
  controller: AbortController;
};

export type AutoSubscribeState = {
  attempted: boolean;
  pushSupported: boolean;
  isTutorSession: boolean;
  settingsLoaded: boolean;
  settings: ReminderSettings;
  subscribed: boolean;
  permission: PushPermissionState;
  vapidKey: string | null;
  reg: ServiceWorkerRegistration | null;
};

export type AutoSubscribeReady = AutoSubscribeState & {
  vapidKey: string;
  reg: ServiceWorkerRegistration;
};

export type SubscriptionSyncState = {
  synced: boolean;
  pushSupported: boolean;
  isTutorSession: boolean;
  settingsLoaded: boolean;
  settings: ReminderSettings;
  subscribed: boolean;
  permission: PushPermissionState;
  vapidKey: string | null;
  reg: ServiceWorkerRegistration | null;
};

export type SubscriptionSyncReady = SubscriptionSyncState & {
  vapidKey: string;
  reg: ServiceWorkerRegistration;
};

export type SubscriptionCleanupState = {
  loaded: boolean;
  active: boolean;
  subscribed: boolean;
  local: boolean;
  permission: PushPermissionState;
  permissionObserved: boolean;
  failed: boolean;
  removing: boolean;
};

export type CancelledRestorationState = {
  registration: ServiceWorkerRegistration | null;
  active: boolean;
  tutor: boolean;
  manual: boolean;
};

export type DeviceCheck = { registration: ServiceWorkerRegistration };
export type NewsDeviceConfirmation = { ready: boolean; bound: boolean | null };
