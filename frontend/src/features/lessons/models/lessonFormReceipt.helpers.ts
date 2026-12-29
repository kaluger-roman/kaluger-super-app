import type { CreatePaymentReceiptDto, Lesson } from "@shared";

import { prepareSubmitData } from "./lessonForm.helpers";
import type { LessonPaymentAttempt } from "./lessonFormReceipt.types";
import { resolvePaymentAttempt } from "./paymentAttempt.helpers";
import type { LessonFormData } from "../ui/LessonForm/LessonForm.types";

export const prepareEditorReceiptSave = (
  pendingReceipt: CreatePaymentReceiptDto,
  previous: LessonPaymentAttempt | null,
  lesson: Lesson,
  formData: LessonFormData
) => {
  const data = prepareSubmitData(formData, { lesson, managedPayment: true, pendingReceipt });
  const { requestId, ...receipt } = pendingReceipt;
  const sequence = previous ? previous.sequence + 1 : 0;
  const resolved = resolvePaymentAttempt(
    { data, receipt },
    previous,
    sequence === 0 ? requestId : `${requestId}-${sequence}`
  );
  const attempt = previous && resolved === previous ? previous : { ...resolved, sequence };
  return {
    attempt,
    input: { lesson, data, paymentReceipt: { ...receipt, requestId: attempt.requestId } },
  };
};
