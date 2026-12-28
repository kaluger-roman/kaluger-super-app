import { runRefundOperation } from "../../services/paymentRefunds";
import { handlePaymentRequest } from "./paymentReceipts.helpers";
import { parseCreatePaymentRefund, parseVoidPaymentRefund } from "./paymentRefunds.validators";

export const voidPaymentRefund = handlePaymentRequest((req, tutorId, timezone) =>
  runRefundOperation(tutorId, timezone, {
    kind: "void-refund",
    receiptId: req.params.id,
    refundId: req.params.refundId,
    payload: parseVoidPaymentRefund(req.body),
  })
);

export const createPaymentRefund = handlePaymentRequest((req, tutorId, timezone) =>
  runRefundOperation(tutorId, timezone, {
    kind: "refund",
    payload: parseCreatePaymentRefund(req.body),
  })
);
