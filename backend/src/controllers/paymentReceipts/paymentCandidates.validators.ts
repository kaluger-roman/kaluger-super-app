import { isCalendarDay } from "../../services/paymentReceipts";
import type { PaymentCandidateQuery } from "../../services/paymentReceipts";
import { invalid, readInstant, readString } from "./paymentReceipts.helpers";
import type { JsonObject } from "./paymentReceipts.helpers";

const readCursor = (value: unknown) => {
  try {
    const encoded = readString(value);
    if (encoded.length > 400 || !/^[\w-]+$/.test(encoded)) return invalid();
    const parts: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!Array.isArray(parts) || parts.length !== 2) return invalid();
    return { startTime: readInstant(parts[0]), id: readString(parts[1]) };
  } catch {
    return invalid("Некорректная позиция списка уроков");
  }
};

export const parsePaymentCandidates = (
  body: JsonObject,
  timezone: string
): PaymentCandidateQuery => {
  const { mode, month } = body;
  if (mode !== "before" && mode !== "after" && mode !== "month") {
    return invalid("Выберите период уроков");
  }
  if (mode === "month" && (typeof month !== "string" || !isCalendarDay(`${month}-01`))) {
    return invalid("Укажите месяц уроков");
  }
  return {
    mode,
    timezone,
    studentId: readString(body.studentId),
    reference: readInstant(body.reference),
    month: mode === "month" ? readString(month) : undefined,
    anchorLessonId: body.anchorLessonId === undefined ? undefined : readString(body.anchorLessonId),
    cursor: body.cursor === undefined ? undefined : readCursor(body.cursor),
  };
};
