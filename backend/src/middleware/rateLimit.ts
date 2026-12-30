import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import type { StudentRequest } from "../types";
import type { AuthRequest } from "./auth";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const isTestEnv = process.env.NODE_ENV === "test";

const baseConfig = {
  windowMs: FIFTEEN_MINUTES,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTestEnv,
};

export const authRateLimiter = rateLimit({
  ...baseConfig,
  max: 20,
  message: { error: "Слишком много попыток. Попробуйте позже" },
});

export const adminLoginRateLimiter = rateLimit({
  ...baseConfig,
  max: 5,
  message: { error: "Слишком много попыток. Попробуйте позже" },
});

export const passwordResetRateLimiter = rateLimit({
  ...baseConfig,
  max: 5,
  message: { error: "Слишком много попыток. Попробуйте позже" },
});

export const studentAuthRateLimiter = rateLimit({
  ...baseConfig,
  max: 20,
  message: { error: "Слишком много попыток. Попробуйте позже" },
});

export const studentRegistrationRateLimiter = rateLimit({
  ...baseConfig,
  max: 5,
  message: { error: "Слишком много попыток. Попробуйте позже" },
});

export const studentInvitationValidationRateLimiter = rateLimit({
  ...baseConfig,
  max: 30,
  message: { error: "Слишком много попыток. Попробуйте позже" },
});

// Device generations survive unsubscription for a finite window. Bound their creation
// by the authenticated account, including requests from multiple tabs or devices.
export const pushBindingRateLimiter = rateLimit({
  ...baseConfig,
  max: 120,
  keyGenerator: (request) => {
    const { user, studentUser } = request as AuthRequest & StudentRequest;
    if (user?.userId) return "tutor:" + user.userId;
    if (studentUser?.studentUserId) return "student:" + studentUser.studentUserId;
    return ipKeyGenerator(request.ip ?? "");
  },
  message: { error: "Слишком много изменений подписок. Попробуйте позже" },
});
