import { Alert, Button, Checkbox, FormControlLabel, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { isPaymentDateMissing } from "@shared";
import type { PaymentReceipt } from "@shared";

import { paymentReceiptEditorModel, paymentReceiptEditorSubmitModel } from "../../../models";
import { PaymentDistribution } from "../../PaymentDistribution";

type Props = { receipt: PaymentReceipt };

export const PaymentReceiptEditContent = ({ receipt }: Props) => {
  const draft = useUnit(paymentReceiptEditorModel.$editDraft);
  const saving = useUnit(paymentReceiptEditorModel.$saving);
  const confirmDate = useUnit(paymentReceiptEditorModel.$confirmDate);
  const allowZero = useUnit(paymentReceiptEditorSubmitModel.$allowZero);
  const zeroCorrection = useUnit(paymentReceiptEditorSubmitModel.$zeroCorrection);
  const refundError = useUnit(paymentReceiptEditorSubmitModel.$refundError);
  const actions = useUnit({
    changeDraft: paymentReceiptEditorModel.editDraftChanged,
    changeDateConfirmation: paymentReceiptEditorModel.dateConfirmationChanged,
    addAllocation: paymentReceiptEditorModel.addAllocationRequested,
  });
  const excluded = receipt.allocations.some(
    ({ allocationId }) => !draft.allocations.some(({ lesson }) => lesson.id === allocationId)
  );

  return (
    <>
      {draft.date === receipt.date && isPaymentDateMissing(receipt) && (
        <>
          <Typography component="p" variant="caption" color="text.secondary">
            Дата оплаты не указана. Показан день из отчёта.
          </Typography>
          <FormControlLabel
            control={
              <Checkbox
                checked={confirmDate}
                disabled={saving}
                onChange={(event) => actions.changeDateConfirmation(event.target.checked)}
              />
            }
            label="Подтвердить дату оплаты"
          />
        </>
      )}
      <PaymentDistribution
        draft={draft}
        onChange={actions.changeDraft}
        canRemoveLesson
        allowZero={allowZero}
      />
      {zeroCorrection && (
        <Alert severity="info">
          Отметка об оплате урока сохранится, поступление исчезнет из истории.
        </Alert>
      )}
      {receipt.studentId && (
        <Button variant="outlined" onClick={actions.addAllocation}>
          Добавить уроки
        </Button>
      )}
      {refundError && <Alert severity="error">{refundError}</Alert>}
      {excluded && !refundError && (
        <Alert severity="info">
          У исключённого урока будет снята доля этого поступления. Остальные оплаты сохранятся.
        </Alert>
      )}
    </>
  );
};
