import { createEffect } from "effector";

import { lessonsApi, paymentReceiptsApi } from "@shared";
import type { Lesson, PaymentReceipt } from "@shared";

import { hasMultipleLessonPayments } from "./paymentRefunds.helpers";
import type { RefundTarget } from "./paymentRefunds.types";

export const selectReceiptError = "У урока несколько поступлений. Выберите исходное поступление.";

export const loadRefundSourceFx = createEffect(
  async (target: RefundTarget): Promise<PaymentReceipt | Lesson> => {
    if (target.kind === "receipt") return paymentReceiptsApi.getById(target.id);
    const lesson = await lessonsApi.getById(target.id);
    if (hasMultipleLessonPayments(lesson)) throw new Error(selectReceiptError);
    return lesson.paymentReceiptId ? paymentReceiptsApi.getById(lesson.paymentReceiptId) : lesson;
  }
);
