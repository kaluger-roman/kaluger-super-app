import { Router } from "express";
import {
  createPaymentReceipt,
  createPaymentRefund,
  editPaymentReceipt,
  getPaymentCandidateLessons,
  getPaymentReceipt,
  mergePaymentReceipts,
  splitPaymentReceipt,
  voidPaymentReceipt,
  voidPaymentRefund,
} from "../controllers/paymentReceipts";
import { authenticateToken } from "../middleware/auth";

export const paymentReceiptsRouter = Router();

paymentReceiptsRouter.use(authenticateToken);
paymentReceiptsRouter.get("/lessons", getPaymentCandidateLessons);
paymentReceiptsRouter.post("/", createPaymentReceipt);
paymentReceiptsRouter.post("/refunds", createPaymentRefund);
paymentReceiptsRouter.post("/merge", mergePaymentReceipts);
paymentReceiptsRouter.get("/:id", getPaymentReceipt);
paymentReceiptsRouter.patch("/:id", editPaymentReceipt);
paymentReceiptsRouter.post("/:id/split", splitPaymentReceipt);
paymentReceiptsRouter.post("/:id/refunds/:refundId/void", voidPaymentRefund);
paymentReceiptsRouter.post("/:id/void", voidPaymentReceipt);
