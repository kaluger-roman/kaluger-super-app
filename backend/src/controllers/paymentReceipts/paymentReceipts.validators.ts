import type {
  CreatePaymentReceipt,
  EditPaymentReceipt,
  MergePaymentReceipts,
  NewPaymentAllocation,
  SplitPaymentReceipt,
  VersionedPaymentReceipt,
  VoidPaymentReceipt,
} from "../../types";
import {
  MAX_ALLOCATION_KOPECKS,
  MAX_RECEIPT_KOPECKS,
  requireMatchingAllocationSum,
} from "../../services/paymentReceipts";
import {
  invalid,
  readDay,
  readInstant,
  readObject,
  readRequestId,
  readString,
  readTaxChoice,
} from "./paymentReceipts.helpers";
import type { JsonObject } from "./paymentReceipts.helpers";

export const readKopecks = (value: unknown, maximum: number): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= maximum
    ? value
    : invalid("Укажите положительную сумму в копейках");

const MAX_RECEIPT_ITEMS = 500;

export const readItems = (value: unknown, minimum = 1): JsonObject[] => {
  if (!Array.isArray(value) || value.length < minimum) return invalid("Выберите доли поступления");
  if (value.length > MAX_RECEIPT_ITEMS) {
    return invalid(`В одном поступлении можно распределить до ${MAX_RECEIPT_ITEMS} уроков`);
  }
  return value.map(readObject);
};

const checkDistribution = <T extends { amountKopecks: number }>(
  items: T[],
  total: number,
  key: (item: T) => string
) => {
  if (new Set(items.map(key)).size !== items.length)
    invalid("Одна и та же доля выбрана несколько раз");
  requireMatchingAllocationSum(
    total,
    items.map(({ amountKopecks }) => amountKopecks)
  );
  return items;
};

const readNewShare = (body: JsonObject): NewPaymentAllocation => {
  if ("allocationId" in body) return invalid();
  return {
    lessonId: readString(body.lessonId),
    expectedUpdatedAt: readInstant(body.expectedUpdatedAt).toISOString(),
    amountKopecks: readKopecks(body.amountKopecks, MAX_ALLOCATION_KOPECKS),
    ...readTaxChoice(body),
  };
};

const readAmounts = (body: JsonObject, allowZero = false) => ({
  requestId: readRequestId(body.requestId),
  date: readDay(body.date),
  amountKopecks:
    allowZero && body.amountKopecks === 0
      ? 0
      : readKopecks(body.amountKopecks, MAX_RECEIPT_KOPECKS),
});

export const readVersion = (body: JsonObject): VersionedPaymentReceipt => ({
  requestId: readRequestId(body.requestId),
  expectedRevision: readString(body.expectedRevision),
});

export const parseCreatePaymentReceipt = (input: unknown): CreatePaymentReceipt => {
  const body = readObject(input);
  const fields = readAmounts(body);
  const allocations = readItems(body.allocations).map(readNewShare);
  const studentId = body.studentId === null ? null : readString(body.studentId);
  if (body.standalone !== undefined && typeof body.standalone !== "boolean") return invalid();
  if ((body.standalone || studentId === null) && allocations.length !== 1) {
    return invalid("Самостоятельное поступление должно относиться к одному уроку");
  }
  return {
    ...fields,
    studentId,
    ...(body.standalone === true && { standalone: true }),
    allocations: checkDistribution(allocations, fields.amountKopecks, (item) => item.lessonId),
  };
};

export const parseEditPaymentReceipt = (input: unknown): EditPaymentReceipt => {
  const body = readObject(input);
  if (body.confirmDate !== undefined && typeof body.confirmDate !== "boolean") {
    return invalid("Некорректное подтверждение даты оплаты");
  }
  const fields = readAmounts(body, true);
  const allocations = readItems(body.allocations).map((item) => {
    if (!("allocationId" in item)) return readNewShare(item);
    if ("lessonId" in item || "expectedUpdatedAt" in item) return invalid();
    return {
      allocationId: readString(item.allocationId),
      amountKopecks:
        fields.amountKopecks === 0 && item.amountKopecks === 0
          ? 0
          : readKopecks(item.amountKopecks, MAX_ALLOCATION_KOPECKS),
      ...readTaxChoice(item),
    };
  });
  return {
    ...fields,
    ...readVersion(body),
    ...(body.confirmDate === true && { confirmDate: true }),
    allocations: checkDistribution(allocations, fields.amountKopecks, (item) =>
      "allocationId" in item ? `allocation:${item.allocationId}` : `lesson:${item.lessonId}`
    ),
  };
};

export const parseMergePaymentReceipts = (input: unknown): MergePaymentReceipts => {
  const body = readObject(input);
  const fields = readAmounts(body);
  const sources = readItems(body.sources, 2).map(
    (item): MergePaymentReceipts["sources"][number] => {
      if (item.kind !== "single" && item.kind !== "receipt") return invalid();
      return {
        kind: item.kind,
        id: readString(item.id),
        revision: readString(item.revision),
        amountKopecks: readKopecks(item.amountKopecks, MAX_ALLOCATION_KOPECKS),
      };
    }
  );
  return {
    ...fields,
    sources: checkDistribution(sources, fields.amountKopecks, (item) => `${item.kind}:${item.id}`),
  };
};

export const parseSplitPaymentReceipt = (input: unknown): SplitPaymentReceipt => {
  const body = readObject(input);
  const dates = readItems(body.dates, 2).map((item) => ({
    allocationId: readString(item.allocationId),
    date: readDay(item.date),
  }));
  if (new Set(dates.map((item) => item.allocationId)).size !== dates.length) invalid();
  return { ...readVersion(body), dates };
};

export const parseVoidPaymentReceipt = (input: unknown): VoidPaymentReceipt => {
  const body = readObject(input);
  if (body.confirmedNoMoney !== true) {
    return invalid("Подтвердите, что деньги по этому поступлению не приходили");
  }
  return { ...readVersion(body), confirmedNoMoney: true };
};
