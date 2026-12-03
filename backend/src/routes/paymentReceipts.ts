import { Router } from "express";
import {
  createPaymentReceipt,
  editPaymentReceipt,
  getPaymentCandidateLessons,
  getPaymentReceipt,
  mergePaymentReceipts,
  splitPaymentReceipt,
  voidPaymentReceipt,
} from "../controllers/paymentReceipts";
import { authenticateToken } from "../middleware/auth";

export const paymentReceiptsRouter = Router();

paymentReceiptsRouter.use(authenticateToken);
paymentReceiptsRouter.get("/lessons", getPaymentCandidateLessons);
paymentReceiptsRouter.post("/", createPaymentReceipt);
paymentReceiptsRouter.post("/merge", mergePaymentReceipts);
paymentReceiptsRouter.get("/:id", getPaymentReceipt);
paymentReceiptsRouter.patch("/:id", editPaymentReceipt);
paymentReceiptsRouter.post("/:id/split", splitPaymentReceipt);
paymentReceiptsRouter.post("/:id/void", voidPaymentReceipt);
