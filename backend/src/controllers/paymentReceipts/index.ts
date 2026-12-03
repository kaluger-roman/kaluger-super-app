import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { getPaymentReceiptForTutor } from "../../services/incomeHistory";
import {
  listPaymentCandidates,
  paymentTimezone,
  runPaymentReceiptOperation,
  singlePaymentResult,
} from "../../services/paymentReceipts";
import { PaymentReceiptError } from "../../utils";
import { parsePaymentCandidates } from "./paymentCandidates.validators";
import {
  parseCreatePaymentReceipt,
  parseEditPaymentReceipt,
  parseMergePaymentReceipts,
  parseSplitPaymentReceipt,
  parseVoidPaymentReceipt,
} from "./paymentReceipts.validators";

export { parseCreatePaymentReceipt } from "./paymentReceipts.validators";

const handlePaymentRequest =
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

export const getPaymentReceipt = handlePaymentRequest(async (req, tutorId, timezone) => {
  const receipt = await getPaymentReceiptForTutor(tutorId, req.params.id, timezone);
  if (!receipt) throw new PaymentReceiptError(404, "Поступление не найдено");
  return receipt;
});

export const getPaymentCandidateLessons = handlePaymentRequest((req, tutorId, timezone) =>
  listPaymentCandidates(tutorId, parsePaymentCandidates(req.query, timezone))
);

export const createPaymentReceipt = handlePaymentRequest(async (req, tutorId, timezone) =>
  singlePaymentResult(
    await runPaymentReceiptOperation(tutorId, timezone, {
      kind: "create",
      payload: parseCreatePaymentReceipt(req.body),
    })
  )
);

export const mergePaymentReceipts = handlePaymentRequest(async (req, tutorId, timezone) =>
  singlePaymentResult(
    await runPaymentReceiptOperation(tutorId, timezone, {
      kind: "merge",
      payload: parseMergePaymentReceipts(req.body),
    })
  )
);

export const editPaymentReceipt = handlePaymentRequest(async (req, tutorId, timezone) =>
  singlePaymentResult(
    await runPaymentReceiptOperation(tutorId, timezone, {
      kind: "edit",
      id: req.params.id,
      payload: parseEditPaymentReceipt(req.body),
    })
  )
);

export const splitPaymentReceipt = handlePaymentRequest((req, tutorId, timezone) =>
  runPaymentReceiptOperation(tutorId, timezone, {
    kind: "split",
    id: req.params.id,
    payload: parseSplitPaymentReceipt(req.body),
  })
);

export const voidPaymentReceipt = handlePaymentRequest(async (req, tutorId, timezone) =>
  singlePaymentResult(
    await runPaymentReceiptOperation(tutorId, timezone, {
      kind: "void",
      id: req.params.id,
      payload: parseVoidPaymentReceipt(req.body),
    })
  )
);
