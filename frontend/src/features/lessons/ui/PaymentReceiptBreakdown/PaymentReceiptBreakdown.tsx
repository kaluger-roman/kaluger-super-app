import type { FC } from "react";

import { Button, Box, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { CommissionBadge, isPaymentDateMissing, STUDENT_TAX_RULE_LABELS } from "@shared";
import type { PaymentReceipt } from "@shared";

import * as Styled from "./PaymentReceiptBreakdown.styled";
import { receiptLessonNavigationModel } from "../../models";
import { formatReceiptDay, toAllocationLesson } from "../../models/paymentPresentation.helpers";
import { formatPaymentLessonTime, formatPaymentMoney } from "../PaymentDistribution";

type PaymentReceiptBreakdownProps = { receipt: PaymentReceipt; canOpenLessons?: boolean };

export const PaymentReceiptBreakdown: FC<PaymentReceiptBreakdownProps> = ({
  receipt,
  canOpenLessons = false,
}) => {
  const openLesson = useUnit(receiptLessonNavigationModel.receiptLessonOpened);
  return (
    <>
      <Styled.Total>
        <Box>
          <Typography variant="body2">{formatReceiptDay(receipt.date)}</Typography>
          {isPaymentDateMissing(receipt) && (
            <Typography component="div" variant="caption" color="text.secondary">
              Дата оплаты не указана
            </Typography>
          )}
        </Box>
        <Styled.Amount variant="h5">{formatPaymentMoney(receipt.receivedAmount)}</Styled.Amount>
      </Styled.Total>
      <Styled.Lessons aria-label="Уроки поступления">
        {receipt.allocations.map((allocation) => {
          const lesson = toAllocationLesson(allocation);
          const { lessonId, tax, commissionCredit } = allocation;
          return (
            <Styled.Lesson key={allocation.allocationId}>
              <Box>
                <Typography variant="body2">
                  <strong>{lesson.subject}</strong>
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatPaymentLessonTime(lesson)} · {lesson.status}
                </Typography>
                {receipt.allocations.length > 1 && allocation.hasPaymentDate === false && (
                  <Typography component="div" variant="caption" color="text.secondary">
                    Дата оплаты не указана
                  </Typography>
                )}
                {lesson.taxMode && (
                  <Typography display="block" variant="caption" color="text.secondary">
                    {STUDENT_TAX_RULE_LABELS[lesson.taxMode]}
                  </Typography>
                )}
                {tax?.kind === "TAXED" && (
                  <Typography display="block" variant="caption" color="text.secondary">
                    Налог {formatPaymentMoney(tax.amount)} ({tax.rate}%)
                  </Typography>
                )}
                {tax?.kind === "OUTSIDE_PERIODS" && (
                  <Typography display="block" variant="caption">
                    Вне налогового периода
                  </Typography>
                )}
                {commissionCredit !== null && commissionCredit > 0 && (
                  <CommissionBadge
                    credit={{ amount: commissionCredit, state: "FACT" }}
                    variant="full"
                  />
                )}
                {canOpenLessons && lessonId !== null && (
                  <Button
                    size="small"
                    onClick={() => openLesson(lessonId)}
                    aria-label={`Открыть урок ${lesson.subject} · ${formatPaymentLessonTime(lesson)}`}
                  >
                    Открыть урок
                  </Button>
                )}
              </Box>
              <Styled.Amount variant="body2">
                {formatPaymentMoney(allocation.receivedAmount)}
              </Styled.Amount>
            </Styled.Lesson>
          );
        })}
      </Styled.Lessons>
    </>
  );
};
