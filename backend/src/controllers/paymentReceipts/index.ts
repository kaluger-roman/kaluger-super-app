import { handlePaymentRequest } from "./paymentReceipts.helpers";
import { getPaymentReceiptForTutor } from "../../services/incomeHistory";
import {
  listPaymentCandidates,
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

export { createPaymentRefund, voidPaymentRefund } from "./paymentRefunds";
export { parseCreatePaymentReceipt } from "./paymentReceipts.validators";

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
