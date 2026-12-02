export const CALL_SIGNAL_TYPES = [
  "call_invite",
  "call_accept",
  "call_reject",
  "call_cancel",
  "call_hangup",
  "webrtc_offer",
  "webrtc_answer",
  "webrtc_ice",
  "call_media_state",
  "call_connected",
  "presence_update",
  "call_resume",
  "call_sync",
] as const;

export const PRESENCE_STATES = ["on_screen", "background"] as const;

export const SDP_MAX_LENGTH = 64 * 1024;
export const OFFER_ID_MAX_LENGTH = 64;
export const ICE_CANDIDATE_MAX_LENGTH = 1024;
export const ICE_FIELD_MAX_LENGTH = 256;
export const INVITE_ID_MAX_LENGTH = 64;
export const LESSON_ID_MAX_LENGTH = 64;
export const PUSH_ENDPOINT_MAX_LENGTH = 2048;
export const WS_MAX_PAYLOAD_BYTES = 128 * 1024;
