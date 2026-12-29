import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { isCalendarDay, paymentTimezone } from "../../services/paymentReceipts";
import { PaymentReceiptError } from "../../utils";

export const handlePaymentRequest =
  (read: (req: AuthRequest, tutorId: string, timezone: string) => Promise<unknown>) =>
  async (req: AuthRequest, res: Response) => {
    try {
      const data = await read(req, req.user!.userId, paymentTimezone(req.headers["x-timezone"]));
      return res.json(data);
    } catch (error) {
      if (error instanceof PaymentReceiptError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("Payment receipt request error:", error);
      return res.status(500).json({ error: "Внутренняя ошибка сервера" });
    }
  };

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

export const readRequestId = (value: unknown) => {
  const requestId = readString(value);
  return requestId.length <= 128 ? requestId : invalid("Слишком длинный ключ операции");
};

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

export const readTaxChoice = (body: JsonObject) => {
  if (body.isTaxExempt === undefined) return {};
  if (typeof body.isTaxExempt !== "boolean") {
    return invalid("Некорректная отметка налога поступления");
  }
  return { isTaxExempt: body.isTaxExempt };
};
