import type { FC } from "react";

import { TextField } from "@mui/material";
import { useUnit } from "effector-react";

import * as Styled from "./PaidDetailsFields.styled";
import { lessonFormModel } from "../../../../models";
import { ReceivedAmountField } from "../../../ReceivedAmountField";

type PaidDetailsFieldsProps = {
  isLoading: boolean;
  isMobile: boolean;
};

export const PaidDetailsFields: FC<PaidDetailsFieldsProps> = ({ isLoading, isMobile }) => {
  const { formData, receivedAmountError, fieldChanged } = useUnit({
    formData: lessonFormModel.$formData,
    receivedAmountError: lessonFormModel.$receivedAmountError,
    fieldChanged: lessonFormModel.fieldChanged,
  });

  return (
    <Styled.Row $isMobile={isMobile}>
      <TextField
        label="Дата оплаты"
        type="date"
        fullWidth
        value={formData.paymentDate || ""}
        onChange={(e) => fieldChanged({ field: "paymentDate", value: e.target.value })}
        disabled={isLoading}
        size={isMobile ? "small" : "medium"}
        InputLabelProps={{ shrink: true }}
      />
      <ReceivedAmountField
        value={formData.receivedAmount}
        error={receivedAmountError}
        disabled={isLoading}
        size={isMobile ? "small" : "medium"}
        onChange={(receivedAmount) =>
          fieldChanged({ field: "receivedAmount", value: receivedAmount })
        }
      />
    </Styled.Row>
  );
};
