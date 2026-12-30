import { Router } from "express";

import { studentPushSubscribe, studentPushUnsubscribe } from "../controllers";
import { authenticateStudent } from "../middleware/studentAuth";
import { pushBindingRateLimiter } from "../middleware/rateLimit";

const router: Router = Router();

router.post("/subscribe", authenticateStudent, pushBindingRateLimiter, studentPushSubscribe);
router.delete("/unsubscribe", authenticateStudent, pushBindingRateLimiter, studentPushUnsubscribe);

export { router as studentPushRouter };
