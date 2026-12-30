import { request } from "node:https";
import webpush from "web-push";
import type { PushSubscription, RequestDetails, RequestOptions } from "web-push";
import { createPublicPushAgent, normalizePushEndpoint } from "./webPushEndpoint";

// Push providers return small status responses; the application does not need their bodies.
const MAX_RESPONSE_BYTES = 64 * 1024;

export const sendBoundedNewsPush = async (
  details: RequestDetails,
  timeout: number
): Promise<void> => {
  const endpoint = normalizePushEndpoint(details.endpoint);
  if (!endpoint)
    throw Object.assign(new Error("Недоступный адрес push-службы"), {
      code: "PUSH_ENDPOINT_BLOCKED",
    });
  const agent = createPublicPushAgent();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const pushRequest = request(
        new URL(endpoint),
        { method: details.method, headers: details.headers, agent },
        (response) => {
          let received = 0;
          response.on("data", (chunk: Buffer) => {
            received += chunk.length;
            if (received > MAX_RESPONSE_BYTES) {
              const error = Object.assign(new Error("Слишком большой ответ push-службы"), {
                code: "PUSH_RESPONSE_LIMIT",
              });
              reject(error);
              pushRequest.destroy(error);
            }
          });
          response.on("error", reject);
          response.on("aborted", () => reject(new Error("Ответ push-службы прерван")));
          response.on("end", () => {
            const statusCode = response.statusCode;
            if (statusCode && statusCode >= 200 && statusCode < 300) return resolve();
            reject(
              Object.assign(new Error("Push-служба отклонила передачу"), {
                statusCode,
                headers: response.headers,
              })
            );
          });
        }
      );
      pushRequest.on("error", reject);
      timer = setTimeout(() => {
        const error = Object.assign(new Error("Истёк срок передачи push"), {
          code: "PUSH_DEADLINE",
        });
        reject(error);
        pushRequest.destroy(error);
      }, timeout);
      pushRequest.end(details.body ?? undefined);
    });
  } finally {
    clearTimeout(timer);
    agent.destroy();
  }
};

// Encryption and signing can fail before the provider is contacted.
export const sendNewsPush = async (
  subscription: PushSubscription,
  body: string,
  options: RequestOptions,
  timeout: number
): Promise<void> => {
  let details: RequestDetails;
  try {
    details = webpush.generateRequestDetails(subscription, body, options);
  } catch {
    throw Object.assign(new Error("Не удалось подготовить push-запрос"), {
      code: "PUSH_REQUEST_INVALID",
    });
  }
  await sendBoundedNewsPush(details, timeout);
};
