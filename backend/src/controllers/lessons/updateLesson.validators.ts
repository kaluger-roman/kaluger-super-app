import type { RefundCancellation } from "../../types";
import { LessonUpdateError } from "../../utils";

export const readRefundCancellation = (
  fields: Record<string, unknown>
): RefundCancellation | undefined => {
  const value = fields.refundCancellation;
  if (value === undefined) return undefined;
  if (
    fields.status !== "CANCELLED" ||
    fields.paymentReceipt !== undefined ||
    !value ||
    typeof value !== "object" ||
    !("choice" in value) ||
    (value.choice !== "stay" && value.choice !== "transfer") ||
    !("expectedRevision" in value) ||
    typeof value.expectedRevision !== "string" ||
    !value.expectedRevision.trim()
  )
    throw new LessonUpdateError(400, "Проверьте выбор при отмене урока с возвратом");
  return { choice: value.choice, expectedRevision: value.expectedRevision };
};
