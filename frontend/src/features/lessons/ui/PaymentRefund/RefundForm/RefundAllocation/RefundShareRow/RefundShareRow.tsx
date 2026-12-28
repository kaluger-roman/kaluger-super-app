import { Box, InputAdornment, TextField, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { refundDraftModel } from "../../../../../models";
import type { RefundShare } from "../../../../../models";
import { formatPaymentMoney } from "../../../../PaymentDistribution";
import * as Layout from "../../../PaymentRefund.styled";
import * as Styled from "../../RefundForm.styled";

type Props = { part: RefundShare };
export const RefundShareRow = ({ part }: Props) => {
  const setShare = useUnit(refundDraftModel.shareChanged);
  return (
    <Styled.Allocation>
      <Box>
        <Typography variant="body2">
          <strong>{part.title}</strong>
        </Typography>
        {part.deleted && (
          <Typography variant="caption" color="warning.dark">
            Урок удалён
          </Typography>
        )}
        {part.returned > 0 && (
          <Layout.Label variant="caption">
            Возвращено {formatPaymentMoney(part.returned)}
          </Layout.Label>
        )}
        <Layout.Label variant="caption">Доступно {formatPaymentMoney(part.amount)}</Layout.Label>
        {!part.invalid && (
          <Typography variant="body2">
            Останется <strong>{formatPaymentMoney(part.remaining)}</strong>
          </Typography>
        )}
      </Box>
      <TextField
        label="Возврат"
        size="small"
        value={part.value}
        disabled={!part.amount}
        error={part.invalid}
        onChange={(event) => setShare({ index: part.index, value: event.target.value })}
        slotProps={{
          htmlInput: { inputMode: "decimal", "aria-label": "Возврат за " + part.title },
          input: { endAdornment: <InputAdornment position="end">₽</InputAdornment> },
        }}
      />
    </Styled.Allocation>
  );
};
