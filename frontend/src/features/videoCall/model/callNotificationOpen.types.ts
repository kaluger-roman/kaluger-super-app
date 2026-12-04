import type { CallRole } from "./signaling.types";

export type CallNotificationOpen = {
  callId: string;
  recipient: CallRole | null;
};
