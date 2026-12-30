import webpush from "web-push";
import type { PushSubscription, RequestOptions } from "web-push";
import { prisma } from "./prisma";
import { sendNewsPush } from "./newsPushTransport";
import { deliverToTestPushSink } from "./testPushSink";
import { createPublicPushAgent, normalizePushEndpoint } from "./webPushEndpoint";
import type { WebPushDevice, WebPushOptions, WebPushOutcome, WebPushResult } from "../types";

const isTestEnv = process.env.NODE_ENV === "test";

// A push service that does not answer must not hold a ringing call for long.
const WEB_PUSH_TIMEOUT_MS = 10_000;
const GONE_STATUSES = new Set([404, 410]);

type VapidDetails = { subject: string; publicKey: string; privateKey: string };

const readVapidDetails = (): VapidDetails | null => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return null;
  return { subject: VAPID_SUBJECT, publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY };
};

export const isWebPushConfigured = (): boolean => readVapidDetails() !== null;

const retryDate = (header: unknown) => {
  if (typeof header !== "string") return undefined;
  const milliseconds = /^\d+$/.test(header)
    ? Math.min(86400000, Number(header) * 1000) + Date.now()
    : Date.parse(header);
  return Number.isFinite(milliseconds) ? new Date(milliseconds) : undefined;
};

const transmitWithinDeadline = async (
  subscription: PushSubscription,
  body: string,
  options: RequestOptions
) => {
  const agent = createPublicPushAgent();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      agent.destroy();
      reject(Object.assign(new Error("Истёк срок передачи push"), { code: "PUSH_DEADLINE" }));
    }, WEB_PUSH_TIMEOUT_MS);
  });
  try {
    await Promise.race([
      webpush.sendNotification(subscription, body, { ...options, agent }),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
    agent.destroy();
  }
};

export const sendWebPushDetailed = async (
  device: WebPushDevice,
  payload: unknown,
  options?: WebPushOptions
): Promise<WebPushResult> => {
  const vapidDetails = readVapidDetails();
  if (!vapidDetails) return { status: "NO_CHANNEL", reason: "VAPID_MISSING" };
  const endpoint = normalizePushEndpoint(device.endpoint);
  if (!endpoint) return { status: "FAILED", reason: "ENDPOINT_BLOCKED" };
  const subscription = {
    endpoint,
    keys: { p256dh: device.p256dh, auth: device.auth },
  };
  const body = JSON.stringify(payload);
  const isNews = (payload as { data?: { type?: string } } | null)?.data?.type === "news";
  const requestOptions = { ...options, vapidDetails, timeout: WEB_PUSH_TIMEOUT_MS };
  try {
    if (!(isTestEnv && deliverToTestPushSink(subscription, body, requestOptions))) {
      if (isTestEnv && (process.env.E2E === "1" || isNews))
        return { status: "NO_CHANNEL", reason: "TEST_SINK_ONLY" };
      if (isNews) {
        await sendNewsPush(subscription, body, requestOptions, WEB_PUSH_TIMEOUT_MS);
      } else {
        await transmitWithinDeadline(subscription, body, requestOptions);
      }
    }
    return { status: "ACCEPTED" };
  } catch (error) {
    const transportCode = (error as { code?: string } | null)?.code;
    if (transportCode === "PUSH_REQUEST_INVALID")
      return { status: "FAILED", reason: "REQUEST_INVALID" };
    if (transportCode === "PUSH_ENDPOINT_BLOCKED")
      return { status: "FAILED", reason: "ENDPOINT_BLOCKED" };
    if (transportCode === "PUSH_DEADLINE")
      return { status: "UNKNOWN", reason: "TRANSPORT_TIMEOUT" };
    if (transportCode === "PUSH_RESPONSE_LIMIT")
      return { status: "UNKNOWN", reason: "RESPONSE_LIMIT" };
    const { statusCode: code, headers } = (error ?? {}) as {
      statusCode?: number;
      headers?: Record<string, unknown>;
    };
    if (typeof code !== "number" || !Number.isInteger(code))
      return { status: "UNKNOWN", reason: "TRANSPORT" };
    const reason = "HTTP_" + code;
    if (GONE_STATUSES.has(code)) {
      const { id, bindingVersion, p256dh, auth } = device;
      await prisma.pushSubscription
        .deleteMany({ where: { id, bindingVersion, p256dh, auth } })
        .catch(() => undefined);
      return { status: "GONE", reason };
    }
    if (code === 429 || code === 503)
      return {
        status: "RETRY",
        reason,
        retryAt: retryDate(headers?.["retry-after"] ?? headers?.["Retry-After"]),
      };
    return { status: code >= 400 && code < 500 && code !== 408 ? "FAILED" : "UNKNOWN", reason };
  }
};

export const sendWebPush = async (
  device: WebPushDevice,
  payload: unknown,
  options?: WebPushOptions
): Promise<WebPushOutcome> => {
  const result = await sendWebPushDetailed(device, payload, options);
  if (result.status === "ACCEPTED") return "delivered";
  if (result.status === "GONE") return "gone";
  console.error("Push delivery failed", result.reason);
  return "failed";
};
