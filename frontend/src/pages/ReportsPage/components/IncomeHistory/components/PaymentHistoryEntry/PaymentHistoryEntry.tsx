import { useState } from "react";
import type { FC } from "react";

import { ExpandLess, ExpandMore } from "@mui/icons-material";
import { Box, Checkbox, Chip, Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { paymentReceiptsModel, RefundConfirmation } from "@features";
import { formatCurrency, formatDay, isPaymentDateMissing, pluralize } from "@shared";
import type { IncomeHistoryItem } from "@shared";

import { PaymentHistoryAllocation } from "./PaymentHistoryAllocation";
import * as Styled from "./PaymentHistoryEntry.styled";
import {
  getIncomeHistoryItemKey,
  getIncomeHistoryItemName,
  getMergeSelectionHint,
  incomeHistoryPaymentsModel,
  incomeHistoryReloadModel,
} from "../../../../model";
import { formatEntryLessonLine, IncomeHistoryRow } from "../IncomeHistoryRow";

type PaymentHistoryEntryProps = { entry: IncomeHistoryItem; date: string };

export const PaymentHistoryEntry: FC<PaymentHistoryEntryProps> = ({ entry, date }) => {
  const [expanded, setExpanded] = useState(false);
  const selection = useUnit(incomeHistoryPaymentsModel.$mergeSelection);
  const actions = useUnit({
    select: incomeHistoryPaymentsModel.mergeEntryToggled,
    openLesson: incomeHistoryReloadModel.incomeHistoryLessonOpened,
    manage: paymentReceiptsModel.receiptDialogOpened,
  });
  const selecting = selection !== null;

  if (
    !selecting &&
    (entry.kind === "single" || (entry.isStandalone && entry.allocations[0]?.lessonId))
  ) {
    return <IncomeHistoryRow entry={entry} />;
  }

  const name = getIncomeHistoryItemName(entry);
  const amount = formatCurrency(entry.receivedAmount, { withKopecks: true });
  const hint = selecting ? getMergeSelectionHint(entry, selection[0]?.entry.studentId) : undefined;
  const key = getIncomeHistoryItemKey(entry);
  const selected = selection?.some(({ entry: item }) => getIncomeHistoryItemKey(item) === key);
  const label =
    entry.kind === "receipt"
      ? pluralize(entry.allocations.length, ["урок", "урока", "уроков"])
      : formatEntryLessonLine(entry);
  const breakdownId = `breakdown-${entry.id}`;
  const toggle = () => {
    if (selecting) actions.select({ entry, date });
    else setExpanded((isExpanded) => !isExpanded);
  };

  return (
    <Styled.Container disablePadding>
      <Styled.Header>
        {selecting && (
          <Checkbox
            checked={Boolean(selected)}
            onChange={toggle}
            disabled={Boolean(hint)}
            slotProps={{
              input: {
                "aria-label": `Выбрать ${name}, ${amount}, ${formatDay(new Date(`${date}T00:00:00`))}`,
              },
            }}
          />
        )}
        <Styled.ReceiptButton
          disabled={Boolean(hint)}
          onClick={toggle}
          aria-expanded={selecting ? undefined : expanded}
          aria-controls={!selecting && expanded ? breakdownId : undefined}
        >
          <Box>
            <Styled.Name>
              <Styled.Student variant="body2">{name}</Styled.Student>
              {entry.student?.archived && <Chip label="Архив" size="small" />}
            </Styled.Name>
            <Typography variant="caption" color="text.secondary">
              {label}
            </Typography>
            {isPaymentDateMissing(entry) && (
              <Typography component="div" variant="caption" color="text.secondary">
                Дата оплаты не указана
              </Typography>
            )}
            {hint && (
              <Typography display="block" variant="caption" color="text.secondary">
                {hint}
              </Typography>
            )}
          </Box>
          <Styled.Value>
            <Styled.Amount variant="subtitle1">
              {!selecting && "+"}
              {amount}
            </Styled.Amount>
            {!selecting &&
              (expanded ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />)}
          </Styled.Value>
        </Styled.ReceiptButton>
      </Styled.Header>
      {entry.kind === "receipt" && !selecting && (
        <RefundConfirmation location="history" id={entry.id} />
      )}
      {entry.kind === "receipt" && !selecting && expanded && (
        <Styled.Breakdown id={breakdownId}>
          {entry.allocations.map((allocation) => (
            <PaymentHistoryAllocation
              key={allocation.allocationId}
              allocation={allocation}
              onOpenLesson={actions.openLesson}
              showPaymentDateHint={entry.allocations.length > 1}
            />
          ))}
          <Styled.DetailsButton onClick={() => actions.manage(entry.id)}>
            Детали поступления
          </Styled.DetailsButton>
        </Styled.Breakdown>
      )}
    </Styled.Container>
  );
};
