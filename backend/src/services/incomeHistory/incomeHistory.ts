import type { IncomeHistoryDto, IncomeHistoryReceiptDto } from "../../types";
import { loadPaymentLedger, loadReceiptDetails, withPaymentSnapshot } from "../paymentLedger";
import {
  buildIncomeHistoryContext,
  buildSummary,
  groupIntoDays,
  slicePage,
  toReceiptEntry,
} from "./incomeHistory.helpers";
import type { IncomeHistoryInput } from "./incomeHistory.types";

export const collectIncomeHistory = async ({
  userId,
  range,
  timezone,
  before,
  through,
}: IncomeHistoryInput): Promise<IncomeHistoryDto> => {
  const { legacy, receipts, refunds, user, commissions } = await withPaymentSnapshot((tx) =>
    loadPaymentLedger(tx, userId, range)
  );
  const context = buildIncomeHistoryContext(user, commissions);
  const days = groupIntoDays(legacy, timezone, context, receipts, refunds);

  return { summary: buildSummary(days, context), ...slicePage(days, { before, through }) };
};

export const getPaymentReceiptForTutor = async (
  tutorId: string,
  id: string,
  timezone: string
): Promise<IncomeHistoryReceiptDto | null> => {
  const record = await loadReceiptDetails(tutorId, id);
  if (!record) return null;

  const context = buildIncomeHistoryContext(record.user, record.commissions);
  return toReceiptEntry(record.receipt, timezone, context);
};
