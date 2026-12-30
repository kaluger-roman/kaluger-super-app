import { isCurrentPushBindingEpoch } from "../../lib/pushBindingEpoch";
import { isAllowedPushEndpoint } from "../../lib/webPushEndpoint";
import type { PushSubscriptionDto, PushUnsubscribeDto } from "../../types";

const INVALID_SUBSCRIPTION_ERROR = "Некорректные данные подписки";
const MAX_DEVICE_NAME_LENGTH = 100;
const MAX_PUSH_KEY_LENGTH = 512;

const validKeys = (keys: PushSubscriptionDto["subscription"]["keys"] | undefined) =>
  typeof keys?.p256dh === "string" &&
  keys.p256dh.length > 0 &&
  keys.p256dh.length <= MAX_PUSH_KEY_LENGTH &&
  typeof keys.auth === "string" &&
  keys.auth.length > 0 &&
  keys.auth.length <= MAX_PUSH_KEY_LENGTH;

const validEpoch = (epoch: number | undefined) =>
  epoch === undefined || isCurrentPushBindingEpoch(epoch);

export const validateUnsubscribeData = (
  data: PushUnsubscribeDto | undefined
): data is PushUnsubscribeDto =>
  typeof data?.endpoint === "string" &&
  !!data.endpoint &&
  (data.reason === undefined || ["inactive", "permission", "logout"].includes(data.reason)) &&
  validEpoch(data.bindingEpoch) &&
  (data.keys === undefined || (data.bindingEpoch !== undefined && validKeys(data.keys)));

export const validateSubscriptionData = (
  data: PushSubscriptionDto | undefined
): { isValid: true } | { isValid: false; error: string } => {
  const endpoint = data?.subscription?.endpoint;
  if (typeof endpoint !== "string" || !endpoint || !isAllowedPushEndpoint(endpoint)) {
    return { isValid: false, error: INVALID_SUBSCRIPTION_ERROR };
  }

  if (!validKeys(data?.subscription?.keys) || !validEpoch(data?.bindingEpoch)) {
    return { isValid: false, error: INVALID_SUBSCRIPTION_ERROR };
  }

  if (data?.newsProtocol !== undefined && data.newsProtocol !== 0 && data.newsProtocol !== 1) {
    return { isValid: false, error: INVALID_SUBSCRIPTION_ERROR };
  }

  if (data?.deviceName !== undefined && data.deviceName !== null) {
    if (typeof data.deviceName !== "string") {
      return { isValid: false, error: INVALID_SUBSCRIPTION_ERROR };
    }
    if (data.deviceName.length > MAX_DEVICE_NAME_LENGTH) {
      return { isValid: false, error: "Название устройства слишком длинное" };
    }
  }

  return { isValid: true };
};
