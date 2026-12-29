import { Alert, Checkbox, FormControlLabel, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { lessonFormModel, lessonFormReceiptModel } from "../../../../models";
import { formatPaymentMoney } from "../../../PaymentDistribution";
import { PaymentLessonDetails } from "../../../PaymentLessonDetails";
import { LessonRefundSummary } from "../../../PaymentRefund";
import { PaidDetailsFields } from "../PaidDetailsFields";

type Props = {
  isLoading: boolean;
  isMobile: boolean;
  newPaymentTaxExempt?: boolean;
};

export const LessonFormPayments = ({ isLoading, isMobile, newPaymentTaxExempt }: Props) => {
  const { lesson, formData, preview, canAdd, fieldChanged } = useUnit({
    lesson: lessonFormModel.$editingLesson,
    formData: lessonFormModel.$formData,
    preview: lessonFormModel.$paymentPreview,
    canAdd: lessonFormReceiptModel.$canAddReceipt,
    fieldChanged: lessonFormModel.fieldChanged,
  });
  return (
    <>
      {Boolean(lesson?.refundedAmount) && (
        <Alert severity="info">
          Снять отметку об оплате нельзя. С оплатой связан возврат. Его можно открыть в поступлении.
        </Alert>
      )}
      {lesson && <LessonRefundSummary lesson={lesson} />}
      {preview && (
        <PaymentLessonDetails
          lesson={preview.base}
          canAddPayment={canAdd && !isLoading}
          deferReceipt
          newPaymentTaxExempt={newPaymentTaxExempt}
          editorTerms={preview.editorTerms}
        />
      )}
      {preview?.hasPendingReceipt && (
        <Typography variant="body2" color="text.secondary">
          После сохранения зачтено {formatPaymentMoney(preview.balance.retained)} · Остаток{" "}
          {formatPaymentMoney(preview.balance.remaining)}
        </Typography>
      )}
      {formData.isPaid && !preview?.linked && (
        <PaidDetailsFields isLoading={isLoading} isMobile={isMobile} />
      )}
      {preview?.showExpectation && (
        <FormControlLabel
          control={
            <Checkbox
              checked={preview.expectsRemainder}
              disabled={isLoading}
              onChange={(event) =>
                fieldChanged({ field: "paymentRemainderExpected", value: event.target.checked })
              }
            />
          }
          label="Ожидается доплата"
        />
      )}
    </>
  );
};
