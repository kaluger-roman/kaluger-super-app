import type { FC } from "react";

import { Button, Stack, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { formatDate } from "@shared";
import type { Lesson } from "@shared";

import * as Styled from "./PaymentLessonDetails.styled";
import { paymentReceiptsModel } from "../../models";
import { formatPaymentMoney } from "../PaymentDistribution";

type PaymentLessonDetailsProps = { lesson: Lesson };

export const PaymentLessonDetails: FC<PaymentLessonDetailsProps> = ({ lesson }) => {
  const openReceipt = useUnit(paymentReceiptsModel.receiptDialogOpened);
  const { paymentReceiptId, paymentDate, receivedAmount, price } = lesson;
  if (!paymentReceiptId) return null;

  if (lesson.refundedAmount) {
    return (
      <Stack
        direction={{ xs: "column", sm: "row" }}
        alignItems={{ xs: "stretch", sm: "center" }}
        justifyContent="space-between"
        gap={1}
      >
        <Typography variant="body2" color="success.main">
          💳 Оплачено{paymentDate && `: ${formatDate(paymentDate)}`}
        </Typography>
        <Button variant="outlined" size="small" onClick={() => openReceipt(paymentReceiptId)}>
          Открыть поступление
        </Button>
      </Stack>
    );
  }

  return (
    <Styled.Payment>
      <Typography variant="subtitle2">Оплачено</Typography>
      <Styled.AmountRow>
        <Typography variant="body2">Зачтено за урок</Typography>
        <Styled.Value variant="body2">
          {formatPaymentMoney(receivedAmount ?? price ?? 0)}
        </Styled.Value>
      </Styled.AmountRow>
      {paymentDate && (
        <Styled.AmountRow>
          <Typography variant="body2">Дата получения</Typography>
          <Styled.Value variant="body2">{formatDate(paymentDate)}</Styled.Value>
        </Styled.AmountRow>
      )}
      <Button variant="outlined" size="small" onClick={() => openReceipt(paymentReceiptId)}>
        Открыть поступление
      </Button>
    </Styled.Payment>
  );
};
