import { Alert, DialogTitle } from "@mui/material";
import { useUnit } from "effector-react";

import { PaymentDialogLayout } from "@shared";

import { paymentRefundsModel } from "../../../models";
import * as Styled from "../PaymentRefund.styled";
import { RefundDetails } from "../RefundDetails";
import { RefundForm } from "../RefundForm";

export const RefundDialogs = () => {
  const target = useUnit(paymentRefundsModel.$target);
  const payment = useUnit(paymentRefundsModel.$source);
  const error = useUnit(paymentRefundsModel.$error);
  const pending = useUnit(paymentRefundsModel.loadRefundSourceFx.pending);
  const close = useUnit(paymentRefundsModel.refundClosed);
  if (!payment && error && !pending)
    return (
      <Styled.Window open onClose={close}>
        <DialogTitle>Возврат</DialogTitle>
        <PaymentDialogLayout.Body>
          <Alert severity="error">{error}</Alert>
        </PaymentDialogLayout.Body>
        <PaymentDialogLayout.Actions>
          <Styled.DialogButton onClick={close}>Закрыть</Styled.DialogButton>
        </PaymentDialogLayout.Actions>
      </Styled.Window>
    );
  return target?.location === "details" || target?.location === "blocked" ? (
    <RefundDetails />
  ) : (
    <RefundForm />
  );
};
