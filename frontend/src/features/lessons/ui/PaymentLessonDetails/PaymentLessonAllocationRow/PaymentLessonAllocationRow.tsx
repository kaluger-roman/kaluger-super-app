import { Button, Stack, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { formatDate, STUDENT_TAX_RULE_LABELS } from "@shared";
import type { LessonPaymentAllocation } from "@shared";

import { paymentReceiptsModel, paymentRefundsModel } from "../../../models";
import { formatPaymentMoney } from "../../PaymentDistribution";
import * as Styled from "../PaymentLessonDetails.styled";

type Props = {
  lessonId: string;
  allocation: LessonPaymentAllocation;
  multiple: boolean;
  canRefund: boolean;
};

export const PaymentLessonAllocationRow = ({
  lessonId,
  allocation,
  multiple,
  canRefund,
}: Props) => {
  const actions = useUnit({
    open: paymentReceiptsModel.receiptDialogOpened,
    refund: paymentRefundsModel.lessonReceiptRefundOpened,
  });
  const { receiptId, paymentDate, amount, refundedAmount, isTaxExempt } = allocation;
  const date = paymentDate ? formatDate(paymentDate) : "Дата оплаты не указана";
  const taxLabel = STUDENT_TAX_RULE_LABELS[isTaxExempt ? "withoutTax" : "withTax"];
  const context = `${date} · ${formatPaymentMoney(amount)} · ${taxLabel}`;
  return (
    <Styled.Allocation>
      <Styled.AmountRow>
        <Typography variant="body2">{date}</Typography>
        <Styled.Value variant="body2">{formatPaymentMoney(amount)}</Styled.Value>
      </Styled.AmountRow>
      <Typography variant="caption" color="text.secondary">
        {taxLabel}
      </Typography>
      {refundedAmount > 0 && (
        <Typography variant="caption" color="text.secondary">
          Возвращено {formatPaymentMoney(refundedAmount)}
        </Typography>
      )}
      <Stack direction="row" flexWrap="wrap" gap={0.5}>
        <Button
          size="small"
          variant="outlined"
          aria-label={multiple ? `Открыть поступление ${context}` : undefined}
          onClick={() => actions.open(receiptId)}
        >
          Открыть поступление
        </Button>
        {canRefund && Math.round(amount * 100) > Math.round(refundedAmount * 100) && (
          <Button
            size="small"
            variant="outlined"
            aria-label={`Возврат ${context}`}
            onClick={() => actions.refund({ lessonId, receiptId })}
          >
            Возврат
          </Button>
        )}
      </Stack>
    </Styled.Allocation>
  );
};
