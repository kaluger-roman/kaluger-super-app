import { ChevronRight, UndoRounded } from "@mui/icons-material";
import { Box, Stack, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import type { IncomeHistoryItem } from "@shared";

import * as Styled from "./RefundAction.styled";
import { paymentRefundsModel, getRefundBalance, historyPayment, refundDay } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";
import * as Layout from "../PaymentRefund.styled";
import { RefundConfirmation } from "../RefundConfirmation";

type Props = {
  payment: IncomeHistoryItem;
  location: "history" | "receipt";
};

export const RefundAction = ({ payment, location }: Props) => {
  const actions = useUnit({
    open: paymentRefundsModel.refundFormOpened,
    details: paymentRefundsModel.refundDetailsOpened,
  });
  const current = historyPayment(payment);
  const { available, returned } = getRefundBalance(current);
  return (
    <>
      <Styled.Bar $location={location}>
        <Stack>
          {returned > 0 && (
            <Box>
              <Typography variant="body2">
                <Layout.Negative>Возвращено {formatPaymentMoney(returned)}</Layout.Negative>
                {" · "}Остаток <strong>{formatPaymentMoney(available)}</strong>
              </Typography>
              {current.records.map((record) => (
                <Styled.Entry
                  key={record.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    actions.details({
                      receiptId: payment.id,
                      refundId: record.id,
                      fromReceipt: location === "receipt",
                    });
                  }}
                >
                  {refundDay(record.date)} · −{formatPaymentMoney(record.amount)}
                  <ChevronRight fontSize="small" />
                </Styled.Entry>
              ))}
            </Box>
          )}
          {!returned && !available && (
            <Layout.Label variant="body2">Нет суммы для возврата</Layout.Label>
          )}
        </Stack>
        {available > 0 && (
          <Layout.Action
            variant="outlined"
            startIcon={<UndoRounded />}
            onClick={(event) => {
              event.stopPropagation();
              actions.open({ payment, location });
            }}
          >
            Возврат
          </Layout.Action>
        )}
      </Styled.Bar>
      <RefundConfirmation location={location} id={payment.id} />
    </>
  );
};
