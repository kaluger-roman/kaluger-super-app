import { Agent } from "node:https";
import { createECDH, randomBytes } from "crypto";
import webpush, { WebPushError } from "web-push";
import { prisma } from "../prisma";
import { isWebPushConfigured, sendWebPush, sendWebPushDetailed } from "../webPush";
import { uniqueEmail, useVapidEnv } from "../../__tests__/helpers";

const browserKeys = () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    p256dh: ecdh.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
};

describe("lib/webPush", () => {
  let userId: string;
  let sendMock: jest.SpyInstance;

  useVapidEnv(webpush.generateVAPIDKeys());

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: uniqueEmail(), password: "hashed", name: "Преподаватель" },
    });
    userId = user.id;
  });

  beforeEach(() => {
    sendMock = jest
      .spyOn(webpush, "sendNotification")
      .mockResolvedValue({ statusCode: 201, body: "", headers: {} });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await prisma.pushSubscription.deleteMany({ where: { userId } });
  });

  afterAll(async () => {
    await prisma.user.delete({ where: { id: userId } });
  });

  const createDevice = () =>
    prisma.pushSubscription.create({
      data: {
        endpoint: `https://push.example.com/${randomBytes(6).toString("hex")}`,
        userId,
        ...browserKeys(),
      },
    });

  it("should hand the push to web-push with the VAPID keys, the delivery options and a timeout", async () => {
    const device = await createDevice();

    const outcome = await sendWebPush(
      device,
      { title: "Входящий видеозвонок" },
      { TTL: 40, urgency: "high", topic: "abcdefghijklmnopqrstuvwxyz012345" }
    );

    expect(outcome).toBe("delivered");
    expect(sendMock).toHaveBeenCalledWith(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify({ title: "Входящий видеозвонок" }),
      {
        TTL: 40,
        urgency: "high",
        topic: "abcdefghijklmnopqrstuvwxyz012345",
        timeout: 10_000,
        agent: expect.any(Agent),
        vapidDetails: {
          subject: "mailto:test@test.com",
          publicKey: process.env.VAPID_PUBLIC_KEY,
          privateKey: process.env.VAPID_PRIVATE_KEY,
        },
      }
    );
  });

  it("hands only the verified canonical endpoint to the HTTPS library", async () => {
    const device = await createDevice();
    const alternateSpelling = { ...device, endpoint: "https://PUSH.example.com:443/delivery" };
    await sendWebPushDetailed(alternateSpelling, {});
    expect(sendMock.mock.calls[0][0].endpoint).toBe("https://push.example.com/delivery");
  });

  it("ends a non-settling transport at the absolute deadline with an unknown outcome", async () => {
    const device = await createDevice();
    jest.useFakeTimers();
    sendMock.mockImplementation(() => new Promise(() => undefined));
    try {
      const attempt = sendWebPushDetailed(device, {});
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(attempt).resolves.toMatchObject({
        status: "UNKNOWN",
        reason: "TRANSPORT_TIMEOUT",
      });
      expect(sendMock).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not contact an existing subscription pointing to a private HTTPS endpoint", async () => {
    const device = await createDevice();
    const unsafe = { ...device, endpoint: "https://127.0.0.1:4443/internal" };
    expect(await sendWebPushDetailed(unsafe, {})).toMatchObject({
      status: "FAILED",
      reason: "ENDPOINT_BLOCKED",
    });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("should forget a subscription the push service no longer knows", async () => {
    const device = await createDevice();
    sendMock.mockRejectedValue(new WebPushError("Gone", 410, {}, "", device.endpoint));

    expect(await sendWebPush(device, {})).toBe("gone");
    expect(await prisma.pushSubscription.findUnique({ where: { id: device.id } })).toBeNull();
  });

  it("should keep the subscription when the push service fails or cannot be reached", async () => {
    const device = await createDevice();
    const report = jest.spyOn(console, "error").mockImplementation(() => undefined);

    sendMock.mockRejectedValueOnce(new WebPushError("Error", 500, {}, "", device.endpoint));
    expect(await sendWebPush(device, {})).toBe("failed");
    sendMock.mockRejectedValueOnce(new Error("Socket timeout"));
    expect(await sendWebPush(device, {})).toBe("failed");

    expect(report.mock.calls).toEqual([
      ["Push delivery failed", "HTTP_500"],
      ["Push delivery failed", "TRANSPORT"],
    ]);
    expect(await prisma.pushSubscription.findUnique({ where: { id: device.id } })).not.toBeNull();
  });

  it("should send nothing without VAPID keys", async () => {
    const device = await createDevice();
    delete process.env.VAPID_SUBJECT;

    expect(isWebPushConfigured()).toBe(false);
    expect(await sendWebPush(device, {})).toBe("failed");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, "FAILED"],
    [403, "FAILED"],
    [404, "GONE"],
    [408, "UNKNOWN"],
    [429, "RETRY"],
    [500, "UNKNOWN"],
    [503, "RETRY"],
  ])("classifies HTTP %s as %s without exposing endpoint", async (code, status) => {
    const device = await createDevice();
    const until = new Date(Date.now() + 3600_000).toUTCString();
    sendMock.mockRejectedValueOnce(
      new WebPushError("failure", Number(code), { "retry-after": until }, "", device.endpoint)
    );
    const result = await sendWebPushDetailed(device, {});
    expect(result.status).toBe(status);
    if (status === "RETRY") expect(result).toMatchObject({ retryAt: new Date(until) });
    expect(JSON.stringify(result)).not.toContain(device.endpoint);
  });

  it("does not delete a newer binding after a delayed 410 and handles network ambiguity", async () => {
    const device = await createDevice();
    await prisma.pushSubscription.update({
      where: { id: device.id },
      data: { bindingVersion: { increment: 2 } },
    });
    sendMock.mockRejectedValueOnce({ statusCode: 410 });
    expect(await sendWebPush(device, {})).toBe("gone");
    expect(await prisma.pushSubscription.count({ where: { id: device.id } })).toBe(1);
    sendMock.mockRejectedValueOnce(new Error("timeout"));
    expect(await sendWebPushDetailed(device, {})).toMatchObject({ status: "UNKNOWN" });
  });

  it("should count as configured with all three VAPID values", () => {
    expect(isWebPushConfigured()).toBe(true);
  });
});
