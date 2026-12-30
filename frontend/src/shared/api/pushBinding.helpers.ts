const STORAGE_KEY = "pushBindingEpoch";

// Requests are ordered when they leave the current browser session, not when they reach the
// server. Shared browser storage preserves the counter when the account or tab changes.
export const nextPushBindingEpoch = (): number => {
  const now = Date.now();
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    const next = Math.max(now, Number.isSafeInteger(stored) ? stored + 1 : 0);
    localStorage.setItem(STORAGE_KEY, String(next));
    return next;
  } catch {
    return now;
  }
};
