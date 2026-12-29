import { Box, Typography } from "@mui/material";

import { RefundShareRow } from "./RefundShareRow";
import type { RefundShare } from "../../../../models";
import { formatPaymentMoney } from "../../../PaymentDistribution";
import * as Styled from "../RefundForm.styled";

type Props = {
  rows: RefundShare[];
  hasInvalidShares: boolean;
  difference: number;
  total: number;
  allocated: number;
  fillFullBalance: () => void;
};

export const RefundAllocation = ({
  rows,
  hasInvalidShares,
  difference,
  total,
  allocated,
  fillFullBalance,
}: Props) => (
  <Box>
    <Styled.AllocationHeader>
      <Typography variant="body2">
        <strong>Распределение по урокам</strong>
      </Typography>
      <Styled.FillBalanceButton size="small" onClick={fillFullBalance}>
        Весь остаток
      </Styled.FillBalanceButton>
    </Styled.AllocationHeader>
    {rows.map((part) => (
      <RefundShareRow key={part.id} part={part} />
    ))}
    <Box mt={1} aria-live="polite">
      <Typography variant="body2">
        Распределено <strong>{formatPaymentMoney(allocated / 100)}</strong> из{" "}
        {formatPaymentMoney(total / 100)}
      </Typography>
      {hasInvalidShares && (
        <Typography variant="body2" color="error">
          Укажите от 0 ₽ до доступной суммы за каждый урок.
        </Typography>
      )}
      {difference !== 0 && (
        <Typography variant="body2" color={difference < 0 ? "error" : "warning.dark"}>
          {difference < 0 ? "Сумма превышена на" : "Осталось распределить"}{" "}
          <strong>{formatPaymentMoney(Math.abs(difference) / 100)}</strong>
        </Typography>
      )}
    </Box>
  </Box>
);
