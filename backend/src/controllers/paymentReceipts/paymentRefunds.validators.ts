import type { CreatePaymentRefund, VoidPaymentRefund } from "../../types";
import {
  isCalendarDay,
  MAX_RECEIPT_KOPECKS,
  MAX_ALLOCATION_KOPECKS,
} from "../../services/paymentReceipts";
import { invalid, readObject, readString } from "./paymentReceipts.helpers";
import { readItems, readKopecks, readVersion } from "./paymentReceipts.validators";

export const parseVoidPaymentRefund = (input: unknown): VoidPaymentRefund => {
  const body = readObject(input);
  if (body.confirmed !== true) return invalid("Подтвердите исключение ошибочного возврата");
  return { ...readVersion(body), confirmed: true };
};

export const parseCreatePaymentRefund = (input: unknown): CreatePaymentRefund => {
  const body = readObject(input);
  if (body.kind !== "single" && body.kind !== "receipt") return invalid();
  if (!isCalendarDay(body.date)) return invalid("Укажите дату возврата");
  const amountKopecks = readKopecks(body.amountKopecks, MAX_RECEIPT_KOPECKS);
  const allocations = readItems(body.allocations).map((item) => ({
    allocationId: readString(item.allocationId),
    amountKopecks:
      item.amountKopecks === 0 ? 0 : readKopecks(item.amountKopecks, MAX_ALLOCATION_KOPECKS),
  }));
  if (new Set(allocations.map((item) => item.allocationId)).size !== allocations.length) {
    return invalid("Одна и та же доля выбрана несколько раз");
  }
  if (allocations.reduce((total, item) => total + item.amountKopecks, 0) !== amountKopecks) {
    return invalid("Сумма по урокам должна совпадать с суммой возврата");
  }
  return {
    ...readVersion(body),
    kind: body.kind,
    id: readString(body.id),
    lessonId: body.lessonId === undefined ? undefined : readString(body.lessonId),
    date: body.date,
    amountKopecks,
    allocations,
  };
};
