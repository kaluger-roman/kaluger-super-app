// Match the seven-day tutor/student token lifetime with a day of clock tolerance.
export const PUSH_BINDING_EPOCH_WINDOW_MS = 8 * 24 * 60 * 60 * 1000;

export const isCurrentPushBindingEpoch = (epoch: number, now = Date.now()) =>
  Number.isSafeInteger(epoch) && epoch > 0 && Math.abs(epoch - now) <= PUSH_BINDING_EPOCH_WINDOW_MS;
