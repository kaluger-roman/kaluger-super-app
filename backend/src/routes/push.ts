import { Router } from "express";
import { getVapidKey, subscribe, unsubscribe, getSubscriptions } from "../controllers/push";
import { authenticateToken } from "../middleware/auth";
import { pushBindingRateLimiter } from "../middleware/rateLimit";

export const pushRouter = Router();

pushRouter.get("/vapid-key", getVapidKey);
pushRouter.post("/subscribe", authenticateToken, pushBindingRateLimiter, subscribe);
pushRouter.delete("/unsubscribe", authenticateToken, pushBindingRateLimiter, unsubscribe);
pushRouter.get("/subscriptions", authenticateToken, getSubscriptions);
