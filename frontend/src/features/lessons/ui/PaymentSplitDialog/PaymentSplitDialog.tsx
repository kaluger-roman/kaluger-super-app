import type { FC } from "react";

import { Alert, Box, Button, Dialog, DialogTitle, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { pluralize } from "@shared";
import type { PaymentReceipt } from "@shared";

import * as Styled from "./PaymentSplitDialog.styled";
import { paymentReceiptEditorModel, paymentReceiptEditorSubmitModel } from "../../models";
import { formatReceiptDay, toAllocationLesson } from "../../models/paymentPresentation.helpers";
import { PaymentDateField } from "../PaymentDateField";
import {
  formatPaymentLessonTime,
  formatPaymentMoney,
  PaymentDialogLayout,
} from "../PaymentDistribution";

type PaymentSplitDialogProps = { receipt: PaymentReceipt; onClose: () => void };

export const PaymentSplitDialog: FC<PaymentSplitDialogProps> = ({ receipt, onClose }) => {
  const dates = useUnit(paymentReceiptEditorModel.$splitDates);
  const saving = useUnit(paymentReceiptEditorModel.$saving);
  const canSplit = useUnit(paymentReceiptEditorSubmitModel.$canSplit);
  const error = useUnit(paymentReceiptEditorSubmitModel.$error);
  const actions = useUnit({
    changeDate: paymentReceiptEditorModel.splitDateChanged,
    changeStage: paymentReceiptEditorModel.editorStageChanged,
    split: paymentReceiptEditorModel.submitReceiptSplit,
  });

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose} aria-labelledby="split-payments-title">
      <DialogTitle id="split-payments-title">Разделить поступление</DialogTitle>
      <PaymentDialogLayout.Body>
        <Typography variant="body2">
          <strong>{receipt.studentName}</strong> · {formatReceiptDay(receipt.date)} ·{" "}
          {formatPaymentMoney(receipt.receivedAmount)}
        </Typography>
        <Typography variant="subtitle2">
          После разделения ·{" "}
          {pluralize(receipt.allocations.length, ["поступление", "поступления", "поступлений"])}
        </Typography>
        {receipt.allocations.map((allocation) => {
          const lesson = toAllocationLesson(allocation);
          return (
            <Styled.Lesson key={allocation.allocationId}>
              <Box>
                <Styled.Amount variant="subtitle2">
                  {formatPaymentMoney(allocation.receivedAmount)}
                </Styled.Amount>
                <Typography variant="body2">{lesson.subject}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatPaymentLessonTime(lesson)}
                  {lesson.status === "Урок удалён" ? " · Урок удалён" : ""}
                </Typography>
              </Box>
              <PaymentDateField
                label="Дата получения"
                date={dates[allocation.allocationId] ?? ""}
                onChange={(date) =>
                  actions.changeDate({ allocationId: allocation.allocationId, date })
                }
              />
            </Styled.Lesson>
          );
        })}
        <Alert severity="info">Общая сумма и отметки об оплате уроков сохранятся.</Alert>
        {error && <Alert severity="error">{error}</Alert>}
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        <Button onClick={() => actions.changeStage("details")} disabled={saving}>
          Назад
        </Button>
        <Button
          variant="contained"
          disabled={!canSplit}
          onClick={() => actions.split(crypto.randomUUID())}
        >
          Разделить
        </Button>
      </PaymentDialogLayout.Actions>
    </Dialog>
  );
};
