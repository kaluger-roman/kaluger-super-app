import type { FC } from "react";

import { Alert, Button, Checkbox, FormControlLabel } from "@mui/material";
import { useUnit } from "effector-react";

import type { PaymentReceipt } from "@shared";

import * as Styled from "./PaymentReceiptDialog.styled";
import { paymentReceiptEditorModel } from "../../models";
import { PaymentReceiptBreakdown } from "../PaymentReceiptBreakdown";

type Props = {
  receipt: PaymentReceipt;
  confirmingVoid: boolean;
};

export const PaymentReceiptDetails: FC<Props> = ({ receipt, confirmingVoid }) => {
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
            Поступление исчезнет из отчётов. Отметки об оплате этих уроков будут сняты.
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
          <Styled.Controls>
            <Button variant="outlined" onClick={() => actions.changeStage("edit")}>
              Изменить поступление
            </Button>
            {receipt.allocations.length > 1 && (
              <Button variant="outlined" onClick={() => actions.changeStage("split")}>
                Разделить
              </Button>
            )}
          </Styled.Controls>
          <Button color="error" onClick={() => actions.changeStage("void")}>
            Исключить ошибочную запись
          </Button>
        </>
      )}
    </>
  );
};
