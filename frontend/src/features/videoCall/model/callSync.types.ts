import type { CallRole } from "./signaling.types";

export type ReplyCheck = {
  roles: CallRole[];
  generation: number;
};

export type StaleAcceptSource = {
  visible: boolean;
  // The page's call role, if any.
  role: CallRole | null;
  // Roles whose call_state has not come yet.
  pending: CallRole[];
};

export type ReplyCheckSource = {
  role: CallRole | null;
  // The call of a tapped notification the page still waits for.
  notification: string | null;
  recipient?: CallRole | null;
  generation: number;
};

// A snapshot can identify the call or confirm it is stale. An unavailable socket cannot.
export type NotificationOutcome = "matched" | "stale" | "unavailable";

export type NotificationReconnects = Partial<
  Record<CallRole, "waiting" | "resuming" | "answered" | "unavailable">
>;

export type NotificationTransportUnavailable = {
  role: CallRole;
  displaced: boolean;
  sessionChanged?: true;
};

export type NotificationAnswerSource = {
  pending: string | null;
  // Roles asked with call_sync whose call_state has not come yet.
  asked: CallRole[];
  recipient?: CallRole | null;
  reconnects?: NotificationReconnects;
};

export type NotificationTransportSource = {
  asked: CallRole[];
  recipient: CallRole | null;
  ambiguous?: boolean;
  reconnects: NotificationReconnects;
};
