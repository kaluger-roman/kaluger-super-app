import { AxiosError } from "axios";

import { api } from "./base";
import { publicApi } from "./client";
import type {
  VapidKeyResponse,
  SubscribeRequest,
  PushSubscriptionInfo,
  ReminderSettingsResponse,
  UpdateReminderSettingsRequest,
} from "./notifications.types";
import { nextPushBindingEpoch } from "./pushBinding.helpers";

export const notificationsApi = {
  getVapidKey: async (): Promise<VapidKeyResponse> => {
    const response = await publicApi.get("/push/vapid-key");
    return response.data;
  },

  subscribe: async (
    data: SubscribeRequest,
    background?: { signal: AbortSignal; token: string | null }
  ): Promise<PushSubscriptionInfo> => {
    const response = await api.post<PushSubscriptionInfo>(
      "/push/subscribe",
      { ...data, bindingEpoch: nextPushBindingEpoch() },
      background
        ? {
            signal: background.signal,
            headers: { Authorization: background.token ? `Bearer ${background.token}` : null },
            // A background response must not end the session while credentials are being renewed.
            validateStatus: (status) => status === 401 || (status >= 200 && status < 300),
          }
        : undefined
    );
    if (response.status === 401) {
      throw new AxiosError(
        "Request failed with status code 401",
        AxiosError.ERR_BAD_REQUEST,
        response.config,
        response.request,
        response
      );
    }
    return response.data;
  },

  unsubscribe: async (
    endpoint: string,
    reason: "inactive" | "permission" | "logout" = "logout",
    keys?: SubscribeRequest["subscription"]["keys"]
  ): Promise<false | void> => {
    const response = await api.delete<{ removed?: boolean }>("/push/unsubscribe", {
      data: { endpoint, reason, bindingEpoch: nextPushBindingEpoch(), ...(keys && { keys }) },
    });
    if (response.data?.removed === false) return false;
  },

  getSubscriptions: async (): Promise<{ subscriptions: PushSubscriptionInfo[] }> => {
    const response = await api.get("/push/subscriptions");
    return response.data;
  },

  getSettings: async (): Promise<ReminderSettingsResponse> => {
    const response = await api.get("/reminder-settings");
    return response.data;
  },

  updateSettings: async (
    data: UpdateReminderSettingsRequest
  ): Promise<ReminderSettingsResponse> => {
    const response = await api.put("/reminder-settings", data);
    return response.data;
  },
};
