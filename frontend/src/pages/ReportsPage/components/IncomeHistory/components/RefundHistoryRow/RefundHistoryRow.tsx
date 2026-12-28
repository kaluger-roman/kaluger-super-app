import { ChevronRight, UndoRounded } from "@mui/icons-material";
import { Box, ListItem, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { paymentRefundsModel } from "@features";
import type { IncomeHistoryRefund } from "@shared";
import { formatCurrency } from "@shared";

import * as Styled from "./RefundHistoryRow.styled";

type Props = { entry: IncomeHistoryRefund };

export const RefundHistoryRow = ({ entry }: Props) => {
  const open = useUnit(paymentRefundsModel.refundDetailsOpened);
  return (
    <ListItem disablePadding>
      <Styled.Row onClick={() => open({ receiptId: entry.receiptId, refundId: entry.id })}>
        <Styled.Icon>
          <UndoRounded fontSize="small" />
        </Styled.Icon>
        <Box>
          <Typography variant="body1">
            <strong>Возврат</strong>
          </Typography>
          <Styled.Name variant="body2">{entry.studentName}</Styled.Name>
        </Box>
        <Styled.Value variant="body1">
          −{formatCurrency(entry.amount, { withKopecks: true })} <ChevronRight fontSize="small" />
        </Styled.Value>
      </Styled.Row>
    </ListItem>
  );
};
