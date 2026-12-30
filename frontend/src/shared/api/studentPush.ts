import type { PushSubscriptionInfo, SubscribeRequest } from "./notifications.types";
import { nextPushBindingEpoch } from "./pushBinding.helpers";
import { studentApi } from "./studentBase";

export const studentPushApi = {
  subscribe: async (data: SubscribeRequest): Promise<PushSubscriptionInfo> => {
    const response = await studentApi.post("/student-push/subscribe", {
      ...data,
      bindingEpoch: nextPushBindingEpoch(),
    });
    return response.data;
  },

  unsubscribe: async (
    endpoint: string,
    keys?: SubscribeRequest["subscription"]["keys"]
  ): Promise<void> => {
    await studentApi.delete("/student-push/unsubscribe", {
      data: { endpoint, bindingEpoch: nextPushBindingEpoch(), ...(keys && { keys }) },
    });
  },
};
