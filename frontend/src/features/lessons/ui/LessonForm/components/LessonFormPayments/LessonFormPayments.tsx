import { Alert, Checkbox, FormControlLabel, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import type { Lesson } from "@shared";

import {
  canStageLessonReceipt,
  getEditorPaymentTerms,
  getFormRemainderExpectation,
  getLessonWithFormPayment,
  hasLinkedPayment,
  lessonBalance,
  lessonFormReceiptModel,
} from "../../../../models";
import { formatPaymentMoney } from "../../../PaymentDistribution";
import { PaymentLessonDetails } from "../../../PaymentLessonDetails";
import { LessonRefundSummary } from "../../../PaymentRefund";
import type { LessonFormData } from "../../LessonForm.types";
import { PaidDetailsFields } from "../PaidDetailsFields";

type Props = {
  lesson?: Lesson;
  formData: LessonFormData;
  isLoading: boolean;
  isMobile: boolean;
  newPaymentTaxExempt?: boolean;
  setFormData: (updater: (previous: LessonFormData) => LessonFormData) => void;
};

export const LessonFormPayments = ({
  lesson,
  formData,
  isLoading,
  isMobile,
  newPaymentTaxExempt,
  setFormData,
}: Props) => {
  const { canAdd, pending } = useUnit({
    canAdd: lessonFormReceiptModel.$canAddReceipt,
    pending: lessonFormReceiptModel.$pendingReceipt,
  });
  const linked = hasLinkedPayment(lesson);
  const base = lesson && getLessonWithFormPayment(lesson, formData);
  const previewReceipt =
    lesson && pending && canStageLessonReceipt(lesson, formData) ? pending : null;
  const projected = lesson && getLessonWithFormPayment(lesson, formData, previewReceipt);
  const projectedBalance = projected && lessonBalance(projected);
  const editorTerms =
    lesson && base && getEditorPaymentTerms(lesson, base.price, formData.taxChoice);
  const showExpectation = Boolean(
    lesson && projected?.isPaid && projectedBalance && projectedBalance.remaining > 0
  );
  return (
    <>
      {Boolean(lesson?.refundedAmount) && (
        <Alert severity="info">
          Снять отметку об оплате нельзя. С оплатой связан возврат. Его можно открыть в поступлении.
        </Alert>
      )}
      {lesson && <LessonRefundSummary lesson={lesson} />}
      {base && (
        <PaymentLessonDetails
          lesson={base}
          canAddPayment={canAdd && !isLoading}
          deferReceipt
          newPaymentTaxExempt={newPaymentTaxExempt}
          editorTerms={editorTerms}
        />
      )}
      {previewReceipt && projectedBalance && (
        <Typography variant="body2" color="text.secondary">
          После сохранения зачтено {formatPaymentMoney(projectedBalance.retained)} · Остаток{" "}
          {formatPaymentMoney(projectedBalance.remaining)}
        </Typography>
      )}
      {formData.isPaid && !linked && (
        <PaidDetailsFields
          formData={formData}
          isLoading={isLoading}
          isMobile={isMobile}
          setFormData={setFormData}
        />
      )}
      {showExpectation && (
        <FormControlLabel
          control={
            <Checkbox
              checked={Boolean(
                lesson && getFormRemainderExpectation(lesson, formData, previewReceipt)
              )}
              disabled={isLoading}
              onChange={(event) =>
                setFormData((previous) => ({
                  ...previous,
                  paymentRemainderExpected: event.target.checked,
                }))
              }
            />
          }
          label="Ожидается доплата"
        />
      )}
    </>
  );
};
