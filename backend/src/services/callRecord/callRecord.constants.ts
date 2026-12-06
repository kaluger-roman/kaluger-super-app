import type { TurnRelayProtocol } from "../../types";

export const DEFAULT_HISTORY_LIMIT = 50;
export const MAX_HISTORY_LIMIT = 100;
export const CALL_TRANSPORT_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1_000;

export const TURN_RELAY_PROTOCOL_FLAGS: Record<TurnRelayProtocol, number> = {
  udp: 1,
  tcp: 2,
  tls: 4,
};

export const CALL_LESSON_SELECT = {
  id: true,
  subject: true,
  startTime: true,
  endTime: true,
} as const;

export const CALL_RECORD_WITH_PEER = {
  select: {
    id: true,
    callerKind: true,
    status: true,
    startedAt: true,
    durationSeconds: true,
    student: { select: { name: true } },
    tutor: { select: { name: true } },
    lesson: { select: CALL_LESSON_SELECT },
  },
} as const;
