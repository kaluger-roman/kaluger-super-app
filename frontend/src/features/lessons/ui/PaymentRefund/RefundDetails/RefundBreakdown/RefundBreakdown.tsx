import { Box, Typography } from "@mui/material";

import type { PaymentRefund } from "@shared";

import { refundDay } from "../../../../models";
import type { RefundPart } from "../../../../models";
import { formatPaymentMoney } from "../../../PaymentDistribution";
import * as Styled from "../../PaymentRefund.styled";

type Props = { selected: PaymentRefund & { parts: RefundPart[] } };

export const RefundBreakdown = ({ selected }: Props) => (
  <Styled.Panel>
    <Styled.Row>
      <span>Возврат · {refundDay(selected.date)}</span>
      <Styled.Negative>−{formatPaymentMoney(selected.amount)}</Styled.Negative>
    </Styled.Row>
    {selected.parts.map((part) => (
      <Styled.Row key={part.id}>
        <Box>
          <Styled.Label variant="body2">Урок · {part.title}</Styled.Label>
          {part.deleted && (
            <Typography variant="caption" color="warning.dark">
              Урок удалён
            </Typography>
          )}
        </Box>
        {selected.parts.length > 1 && <span>{formatPaymentMoney(part.amount)}</span>}
      </Styled.Row>
    ))}
  </Styled.Panel>
);
