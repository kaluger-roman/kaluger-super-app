import { PaymentReceiptError, isValidTimezone, toDateKeyInTimezone } from "../../utils";

const DAY_MS = 86_400_000;

export const paymentTimezone = (header: string | string[] | undefined) =>
  typeof header === "string" && isValidTimezone(header) ? header : "UTC";

export const isCalendarDay = (input: unknown): input is string => {
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input)) return false;
  const utc = new Date(`${input}T00:00:00.000Z`);
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === input;
};

export const startOfPaymentDay = (day: string, timezone: string): Date => {
  const utc = new Date(`${day}T00:00:00.000Z`).getTime();
  if (timezone === "UTC") return new Date(utc);

  // Find the local date boundary without assuming that midnight exists or that
  // the offset is constant on both sides of the boundary.
  let low = utc - DAY_MS;
  let high = utc + DAY_MS;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (toDateKeyInTimezone(new Date(middle), timezone) < day) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return new Date(low);
};

// A correction on the same calendar day preserves the source instant used by financial calculations.
export const sourceDateOnUnchangedDay = (
  day: string,
  timezone: string,
  receivedAt: Date,
  sourceDate: Date | null
): Date | null => (toDateKeyInTimezone(receivedAt, timezone) === day ? sourceDate : null);

export const receiptInstant = (
  day: string,
  timezone: string,
  existing: readonly Date[] = []
): Date => {
  const [first] = existing;
  if (first) {
    const utcDate = first.toISOString().slice(0, 10);
    // Tax rate boundaries are UTC calendar dates. Retain the source day when
    // all allocations already used it and the chosen local day is unchanged.
    if (
      existing.every(
        (date) =>
          date.toISOString().slice(0, 10) === utcDate && toDateKeyInTimezone(date, timezone) === day
      )
    ) {
      return existing.reduce((earliest, date) => (date < earliest ? date : earliest), first);
    }
  }

  const utcMidnight = new Date(`${day}T00:00:00.000Z`);
  if (toDateKeyInTimezone(utcMidnight, timezone) === day) return utcMidnight;

  // Keep the moment inside the chosen day after UTC-based tax rate boundaries
  // on that date. West of UTC the local midnight is already after that boundary.
  const instant = startOfPaymentDay(day, timezone);
  if (toDateKeyInTimezone(instant, timezone) !== day) {
    throw new PaymentReceiptError(400, "Укажите существующую дату поступления");
  }
  return instant;
};
