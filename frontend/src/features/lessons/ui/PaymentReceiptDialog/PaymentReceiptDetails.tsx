import type { FC } from "react";

import { Alert, Button, Checkbox, FormControlLabel } from "@mui/material";
import { useUnit } from "effector-react";

import type { PaymentReceipt } from "@shared";

import * as Styled from "./PaymentReceiptDialog.styled";
import { paymentReceiptEditorModel } from "../../models";
import { PaymentReceiptBreakdown } from "../PaymentReceiptBreakdown";
import { RefundAction } from "../PaymentRefund";

type Props = {
  receipt: PaymentReceipt;
  confirmingVoid: boolean;
};

export const PaymentReceiptDetails: FC<Props> = ({ receipt, confirmingVoid }) => {
  const hasRefunds = receipt.refunds.length > 0;
  const confirmed = useUnit(paymentReceiptEditorModel.$confirmedNoMoney);
  const actions = useUnit({
    changeStage: paymentReceiptEditorModel.editorStageChanged,
    confirmNoMoney: paymentReceiptEditorModel.noMoneyConfirmed,
  });
  return (
    <>
      <PaymentReceiptBreakdown receipt={receipt} canOpenLessons={!confirmingVoid} />
      {confirmingVoid ? (
        <>
          <Alert severity="warning">
            Поступление исчезнет из отчётов. Зачисленные им доли будут исключены из оплат уроков.
          </Alert>
          <FormControlLabel
            control={
              <Checkbox
                checked={confirmed}
                onChange={(_event, checked) => actions.confirmNoMoney(checked)}
              />
            }
            label="Деньги по этому поступлению не приходили"
          />
        </>
      ) : (
        <>
          <RefundAction location="receipt" payment={receipt} />
          <Styled.Controls>
            <Button variant="outlined" onClick={() => actions.changeStage("edit")}>
              Изменить поступление
            </Button>
            {receipt.allocations.length > 1 && !hasRefunds && (
              <Button variant="outlined" onClick={() => actions.changeStage("split")}>
                Разделить
              </Button>
            )}
          </Styled.Controls>
          {hasRefunds ? (
            <Alert severity="info">
              У поступления есть возврат. Его нельзя объединить, разделить или исключить.
            </Alert>
          ) : (
            <Button color="error" onClick={() => actions.changeStage("void")}>
              Исключить ошибочную запись
            </Button>
          )}
        </>
      )}
    </>
  );
};
