import type { FC } from "react";

import { Chip, ListItem, Stack } from "@mui/material";
import { useUnit } from "effector-react";

import { RefundAction } from "@features";
import { CommissionBadge, ReceivedAmountHint, formatCurrency } from "@shared";
import type { IncomeHistoryItem } from "@shared";

import {
  formatEntryLessonLine,
  getEntryName,
  getEntryStatusColor,
  getEntryStatusLabel,
} from "./IncomeHistoryRow.helpers";
import * as Styled from "./IncomeHistoryRow.styled";
import { incomeHistoryReloadModel } from "../../../../model";
import { IncomeHistoryTax } from "../IncomeHistoryTax";

type IncomeHistoryRowProps = {
  entry: IncomeHistoryItem;
};

export const IncomeHistoryRow: FC<IncomeHistoryRowProps> = ({ entry }) => {
  const actions = useUnit({ lessonOpened: incomeHistoryReloadModel.incomeHistoryLessonOpened });

  const lesson = entry.kind === "single" ? entry : entry.allocations[0];
  const lessonId = lesson.lessonId;
  const isPaymentPart =
    entry.kind === "receipt" && (entry.allocations[0]?.lessonPaymentCount ?? 0) > 1;
  if (!lessonId) return null;
  return (
    <ListItem disablePadding>
      <Stack width="100%" minWidth={0}>
        <Styled.RowButton onClick={() => actions.lessonOpened(lessonId)}>
          <Styled.Name>
            <Styled.StudentName variant="body1">
              {entry.kind === "single" ? getEntryName(entry) : entry.studentName}
            </Styled.StudentName>
            {entry.student?.archived && <Chip label="Архив" size="small" />}
            {!entry.student && <Chip label="Пробный урок" size="small" color="info" />}
          </Styled.Name>

          <Styled.Amount>
            {!isPaymentPart && (
              <ReceivedAmountHint
                receivedAmount={entry.receivedAmount}
                price={lesson.price}
                linkedPayment={entry.kind === "receipt"}
              />
            )}
            <Styled.AmountValue variant="subtitle1">
              +{formatCurrency(entry.receivedAmount, { withKopecks: true })}
            </Styled.AmountValue>
          </Styled.Amount>

          <Styled.Meta>
            <Styled.MetaText variant="body2">{formatEntryLessonLine(lesson)}</Styled.MetaText>
            {isPaymentPart && <Chip label="Доля оплаты" size="small" variant="outlined" />}
            {lesson.lessonStatus !== "COMPLETED" && (
              <Chip
                label={getEntryStatusLabel(lesson.lessonStatus)}
                color={getEntryStatusColor(lesson.lessonStatus)}
                size="small"
                variant="outlined"
              />
            )}
            {lesson.hasPaymentDate === false && (
              <Chip
                label="дата оплаты не указана"
                color="warning"
                size="small"
                variant="outlined"
              />
            )}
          </Styled.Meta>

          <Styled.Extras>
            <IncomeHistoryTax tax={lesson.tax} />
            <CommissionBadge
              credit={
                lesson.commissionCredit ? { amount: lesson.commissionCredit, state: "FACT" } : null
              }
              variant="full"
            />
          </Styled.Extras>
        </Styled.RowButton>
        <RefundAction location="history" payment={entry} />
      </Stack>
    </ListItem>
  );
};
