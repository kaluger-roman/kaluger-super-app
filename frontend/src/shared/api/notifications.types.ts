export type VapidKeyResponse = {
  vapidPublicKey: string | null;
  configured: boolean;
};

export type SubscribeRequest = {
  subscription: {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  deviceName?: string;
  newsProtocol?: 0 | 1;
};

export type PushSubscriptionInfo = {
  id: string;
  endpoint: string;
  deviceName: string | null;
  newsProtocol?: number;
  createdAt: string;
};

export type ReminderSettingsResponse = {
  enabled: boolean;
  intervals: number[];
  muteWhenInLesson: boolean;
  callNotificationsEnabled: boolean;
  newsNotificationsEnabled: boolean;
};

export type UpdateReminderSettingsRequest = Partial<ReminderSettingsResponse>;
