import type { FC } from "react";

import { formatCurrency, pluralize } from "@shared";
import type { IncomeHistorySummary as IncomeHistorySummaryData } from "@shared";

import * as Styled from "./IncomeHistorySummary.styled";
import { formatPaymentsCount } from "../../../../model";

type IncomeHistorySummaryProps = {
  summary: IncomeHistorySummaryData;
};

export const IncomeHistorySummary: FC<IncomeHistorySummaryProps> = ({ summary }) => {
  return (
    <Styled.Tiles role="group" aria-label="Итог за период">
      <Styled.Tile $tone="income">
        <Styled.Label variant="caption">Поступило</Styled.Label>
        <Styled.Value variant="h6" data-testid="income-history-total">
          {formatCurrency(summary.total, { withKopecks: true })}
        </Styled.Value>
        <Styled.Hint variant="caption">{formatPaymentsCount(summary.count)}</Styled.Hint>
      </Styled.Tile>

      <Styled.Tile $tone="refund">
        <Styled.Label variant="caption">Возвращено</Styled.Label>
        <Styled.Value variant="h6">
          {formatCurrency(summary.refundTotal, { withKopecks: true })}
        </Styled.Value>
        <Styled.Hint variant="caption">
          {pluralize(summary.refundCount, ["возврат", "возврата", "возвратов"])}
        </Styled.Hint>
      </Styled.Tile>
      <Styled.Tile $tone="net">
        <Styled.Label variant="caption">После возвратов</Styled.Label>
        <Styled.Value variant="h6">
          {formatCurrency(summary.netTotal, { withKopecks: true }).replace("-", "−")}
        </Styled.Value>
        <Styled.Hint variant="caption">за период</Styled.Hint>
      </Styled.Tile>

      {summary.taxTotal !== null && (
        <Styled.Tile $tone="tax">
          <Styled.Label variant="caption">Налог</Styled.Label>
          <Styled.Value variant="h6">{formatCurrency(summary.taxTotal)}</Styled.Value>
          <Styled.Hint variant="caption">с остатка оплат</Styled.Hint>
        </Styled.Tile>
      )}

      {summary.taxExemptTotal !== null && summary.taxExemptTotal > 0 && (
        <Styled.Tile $tone="exempt">
          <Styled.Label variant="caption">Не облагается налогом</Styled.Label>
          <Styled.Value variant="h6">
            {formatCurrency(summary.taxExemptTotal, { withKopecks: true })}
          </Styled.Value>
          <Styled.Hint variant="caption">до возвратов</Styled.Hint>
        </Styled.Tile>
      )}

      {summary.commissionTotal !== null && (
        <Styled.Tile $tone="commission">
          <Styled.Label variant="caption">В счёт комиссий</Styled.Label>
          <Styled.Value variant="h6">
            {formatCurrency(summary.commissionTotal, { withKopecks: true })}
          </Styled.Value>
          <Styled.Hint variant="caption">из полученных сумм</Styled.Hint>
        </Styled.Tile>
      )}
    </Styled.Tiles>
  );
};
