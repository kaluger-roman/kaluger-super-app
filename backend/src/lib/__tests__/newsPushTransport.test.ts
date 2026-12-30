import https from "node:https";
import { createECDH, randomBytes } from "node:crypto";
import webpush from "web-push";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ClientRequest, IncomingMessage } from "node:http";
import { sendBoundedNewsPush, sendNewsPush } from "../newsPushTransport";

const details = {
  endpoint: "https://push.example.com/delivery",
  method: "POST" as const,
  headers: {},
  body: Buffer.from("encrypted"),
};

describe("bounded news transport", () => {
  afterEach(() => jest.restoreAllMocks());

  const simulatedResponse = (
    statusCode: number,
    chunks: Buffer[],
    headers: Record<string, string> = {}
  ) => {
    const response = Object.assign(new PassThrough(), { statusCode, headers });
    const req = Object.assign(new EventEmitter(), { end: jest.fn(), destroy: jest.fn() });
    jest.spyOn(https, "request").mockImplementation(((
      _url: unknown,
      _options: unknown,
      callback: (response: IncomingMessage) => void
    ) => {
      queueMicrotask(() => {
        callback(response as unknown as IncomingMessage);
        for (const chunk of chunks) response.write(chunk);
        response.end();
      });
      return req as unknown as ClientRequest;
    }) as typeof https.request);
    return req;
  };

  it("detects failure during request preparation without contacting the provider", async () => {
    const request = jest.spyOn(https, "request").mockImplementation(() => {
      throw new Error("Unexpected network request");
    });
    await expect(
      sendNewsPush(
        { endpoint: details.endpoint, keys: { p256dh: "invalid", auth: "invalid" } },
        "payload",
        {},
        1000
      )
    ).rejects.toMatchObject({ code: "PUSH_REQUEST_INVALID" });
    expect(request).not.toHaveBeenCalled();
  });

  it("sends the real encrypted body and signed Web Push headers to HTTPS", async () => {
    const req = simulatedResponse(201, [Buffer.from("accepted")]);
    const dh = createECDH("prime256v1");
    const keys = {
      p256dh: dh.generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    };
    const payload = JSON.stringify({ title: "Тест", body: "Текст", data: { type: "news" } });
    await expect(
      sendNewsPush(
        { endpoint: details.endpoint, keys },
        payload,
        {
          TTL: 42,
          urgency: "low",
          vapidDetails: { ...webpush.generateVAPIDKeys(), subject: "mailto:test@example.com" },
        },
        1000
      )
    ).resolves.toBeUndefined();
    expect(https.request).toHaveBeenCalledTimes(1);
    expect(https.request).toHaveBeenCalledWith(
      new URL(details.endpoint),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: expect.stringMatching(/^vapid t=.+, k=.+$/),
          TTL: 42,
          Urgency: "low",
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
        }),
      }),
      expect.any(Function)
    );
    expect(req.end).toHaveBeenCalledTimes(1);
    expect(req.end).toHaveBeenCalledWith(expect.any(Buffer));
    const [body] = jest.mocked(req.end).mock.calls[0];
    expect(body).not.toEqual(Buffer.from(payload));
    expect((body as Buffer).length).toBeGreaterThan(Buffer.byteLength(payload));
  });

  it("discards a successful response body and sends the supplied body", async () => {
    const req = simulatedResponse(201, [Buffer.from("accepted")]);
    await expect(sendBoundedNewsPush(details, 1000)).resolves.toBeUndefined();
    expect(req.end).toHaveBeenCalledWith(details.body);
  });
  it("stops a response exceeding the bounded body size without accumulating it", async () => {
    const req = simulatedResponse(200, [Buffer.alloc(32 * 1024), Buffer.alloc(33 * 1024)]);
    await expect(sendBoundedNewsPush(details, 1000)).rejects.toMatchObject({
      code: "PUSH_RESPONSE_LIMIT",
    });
    expect(req.destroy).toHaveBeenCalledTimes(1);
  });
  it("preserves explicit rejection status and retry headers", async () => {
    simulatedResponse(429, [], { "retry-after": "60" });
    await expect(sendBoundedNewsPush(details, 1000)).rejects.toMatchObject({
      statusCode: 429,
      headers: { "retry-after": "60" },
    });
  });
});
