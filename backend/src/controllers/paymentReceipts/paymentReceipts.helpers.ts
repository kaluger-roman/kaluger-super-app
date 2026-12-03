import { isCalendarDay } from "../../services/paymentReceipts";
import { PaymentReceiptError } from "../../utils";

export type JsonObject = Record<string, unknown>;

export const invalid = (message = "Некорректные данные поступления"): never => {
  throw new PaymentReceiptError(400, message);
};

export const readObject = (value: unknown): JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : invalid();

export const readString = (value: unknown): string =>
  typeof value === "string" && value.trim().length > 0 ? value : invalid();

export const readDay = (value: unknown): string =>
  isCalendarDay(value) ? value : invalid("Укажите дату поступления");

export const readInstant = (value: unknown): Date => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value
    ) ||
    !isCalendarDay(value.slice(0, 10))
  ) {
    return invalid("Некорректная дата урока");
  }
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) ? instant : invalid("Некорректная дата урока");
};
