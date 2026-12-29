import type { FC } from "react";

import { Alert, Box, Button, Dialog, DialogTitle, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { PaymentDialogLayout, PaymentDistribution } from "@features";
import { formatCurrency, formatDay, isPaymentDateMissing } from "@shared";

import * as Styled from "./PaymentMergeDialog.styled";
import {
  formatPaymentsCount,
  getIncomeHistoryItemKey,
  getIncomeHistoryItemName,
  incomeHistoryPaymentsModel,
} from "../../model";

export const PaymentMergeDialog: FC = () => {
  const source = useUnit(incomeHistoryPaymentsModel.$mergeSelection);
  const preview = useUnit(incomeHistoryPaymentsModel.$mergePreview);
  const pending = useUnit(incomeHistoryPaymentsModel.$mergePending);
  const canMerge = useUnit(incomeHistoryPaymentsModel.$canMerge);
  const error = useUnit(incomeHistoryPaymentsModel.$mergeError);
  const actions = useUnit({
    close: incomeHistoryPaymentsModel.mergePreviewClosed,
    change: incomeHistoryPaymentsModel.mergeDraftChanged,
    merge: incomeHistoryPaymentsModel.mergeConfirmed,
    refresh: incomeHistoryPaymentsModel.mergeRefreshRequested,
  });

  if (!preview || !source?.length) return null;
  const { draft } = preview;

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      onClose={pending ? undefined : () => actions.close()}
      aria-labelledby="merge-payments-title"
    >
      <DialogTitle id="merge-payments-title">Объединить оплаты</DialogTitle>
      <PaymentDialogLayout.Body>
        <Typography variant="body2">
          <strong>{getIncomeHistoryItemName(source[0].entry)}</strong> ·{" "}
          {formatPaymentsCount(source.length)} → 1 поступление
        </Typography>
        <Styled.Source>
          <Typography variant="subtitle2">Исходные оплаты</Typography>
          {source.map(({ entry, date }) => (
            <Styled.SourceRow key={getIncomeHistoryItemKey(entry)}>
              <Box>
                <Typography variant="body2">
                  {isPaymentDateMissing(entry)
                    ? "Дата оплаты не указана"
                    : formatDay(new Date(`${date}T00:00:00`))}
                </Typography>
              </Box>
              <Styled.Amount variant="body2">
                {formatCurrency(entry.receivedAmount, { withKopecks: true })}
              </Styled.Amount>
            </Styled.SourceRow>
          ))}
        </Styled.Source>
        <PaymentDistribution draft={draft} onChange={actions.change} allowTaxChange={false} />
        {error && (
          <Alert
            severity="error"
            action={<Button onClick={() => actions.refresh()}>Обновить историю</Button>}
          >
            {error}
          </Alert>
        )}
      </PaymentDialogLayout.Body>
      <PaymentDialogLayout.Actions>
        <Button disabled={pending} onClick={() => actions.close()}>
          Отмена
        </Button>
        <Button variant="contained" disabled={!canMerge} onClick={() => actions.merge()}>
          Объединить оплаты
        </Button>
      </PaymentDialogLayout.Actions>
    </Dialog>
  );
};
