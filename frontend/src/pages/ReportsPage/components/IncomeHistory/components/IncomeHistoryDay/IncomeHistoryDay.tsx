import { memo } from "react";
import type { FC } from "react";

import { formatCurrency, pluralize } from "@shared";
import type { IncomeHistoryDay as IncomeHistoryDayData } from "@shared";

import { formatHistoryDayLabel } from "./IncomeHistoryDay.helpers";
import * as Styled from "./IncomeHistoryDay.styled";
import { formatPaymentsCount, getIncomeHistoryItemKey } from "../../../../model";
import { PaymentHistoryEntry } from "../PaymentHistoryEntry";
import { RefundHistoryRow } from "../RefundHistoryRow";

type IncomeHistoryDayProps = {
  day: IncomeHistoryDayData;
};

const IncomeHistoryDayView: FC<IncomeHistoryDayProps> = ({ day }) => {
  const payments = day.entries.filter((entry) => entry.kind !== "refund").length;
  const refunds = day.entries.length - payments;
  return (
    <Styled.Container aria-label={formatHistoryDayLabel(day.date)}>
      <Styled.Header>
        <Styled.HeaderMain>
          <Styled.DayLabel variant="subtitle1">{formatHistoryDayLabel(day.date)}</Styled.DayLabel>
          {payments > 0 && (
            <Styled.Muted variant="body2">{formatPaymentsCount(payments)}</Styled.Muted>
          )}
          {refunds > 0 && (
            <Styled.Muted variant="body2">
              {pluralize(refunds, ["возврат", "возврата", "возвратов"])}
            </Styled.Muted>
          )}
        </Styled.HeaderMain>
        <Styled.HeaderTotals>
          <Styled.DayTotal $negative={day.total < 0} variant="subtitle1">
            {formatCurrency(day.total, { withKopecks: true }).replace("-", "−")}
          </Styled.DayTotal>
          {day.taxTotal !== null && (
            <Styled.Muted variant="body2">налог {formatCurrency(day.taxTotal)}</Styled.Muted>
          )}
        </Styled.HeaderTotals>
      </Styled.Header>
      <Styled.Rows disablePadding>
        {day.entries.map((entry) =>
          entry.kind === "refund" ? (
            <RefundHistoryRow key={`refund:${entry.id}`} entry={entry} />
          ) : (
            <PaymentHistoryEntry
              key={getIncomeHistoryItemKey(entry)}
              entry={entry}
              date={day.date}
            />
          )
        )}
      </Styled.Rows>
    </Styled.Container>
  );
};

// Pages appended by «Показать ещё» keep earlier day objects, so those days skip re-render.
export const IncomeHistoryDay = memo(IncomeHistoryDayView);
