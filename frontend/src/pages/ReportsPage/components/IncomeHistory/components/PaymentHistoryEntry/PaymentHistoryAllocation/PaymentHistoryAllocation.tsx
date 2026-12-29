import type { FC } from "react";

import { ChevronRight } from "@mui/icons-material";
import { Box, Typography } from "@mui/material";

import { CommissionBadge, ReceivedAmountHint, formatCurrency } from "@shared";
import type { IncomeHistoryAllocation } from "@shared";

import * as Styled from "./PaymentHistoryAllocation.styled";
import { formatEntryLessonLine, getEntryStatusLabel } from "../../IncomeHistoryRow";
import { IncomeHistoryTax } from "../../IncomeHistoryTax";

type PaymentHistoryAllocationProps = {
  allocation: IncomeHistoryAllocation;
  onOpenLesson: (lessonId: string) => void;
  showPaymentDateHint: boolean;
};

export const PaymentHistoryAllocation: FC<PaymentHistoryAllocationProps> = ({
  allocation,
  onOpenLesson,
  showPaymentDateHint,
}) => {
  const { lessonId, receivedAmount, price, tax, commissionCredit } = allocation;
  const title = formatEntryLessonLine(allocation);
  const status = lessonId ? getEntryStatusLabel(allocation.lessonStatus) : "Урок удалён";
  return (
    <Styled.Allocation>
      <Box>
        {lessonId ? (
          <Styled.LessonButton onClick={() => onOpenLesson(lessonId)}>
            {title} <ChevronRight fontSize="small" />
          </Styled.LessonButton>
        ) : (
          <Styled.LessonName variant="body2">{title}</Styled.LessonName>
        )}
        <Typography variant="caption" color="text.secondary">
          {status}
        </Typography>
        {showPaymentDateHint && allocation.hasPaymentDate === false && (
          <Typography component="div" variant="caption" color="text.secondary">
            Дата оплаты не указана
          </Typography>
        )}
        <Styled.Meta>
          <IncomeHistoryTax tax={tax} />
          <CommissionBadge
            credit={commissionCredit ? { amount: commissionCredit, state: "FACT" } : null}
            variant="full"
          />
        </Styled.Meta>
      </Box>
      <Styled.Value>
        <ReceivedAmountHint receivedAmount={receivedAmount} price={price} linkedPayment />
        <Styled.Amount variant="body2">
          {formatCurrency(receivedAmount, { withKopecks: true })}
        </Styled.Amount>
      </Styled.Value>
    </Styled.Allocation>
  );
};
