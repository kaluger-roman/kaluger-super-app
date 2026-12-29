import { useId } from "react";
import type { FC } from "react";

import {
  AttachMoney,
  KeyboardArrowDown,
  Payments,
  UndoRounded,
  AccountBalanceWalletOutlined,
} from "@mui/icons-material";
import { Typography } from "@mui/material";
import { useUnit } from "effector-react";

import { formatCurrency, pluralize } from "@shared";
import type { Statistics } from "@shared";

import * as Styled from "./IncomeCards.styled";
import { formatPaymentsCount, reportsTabsModel } from "../../../model";
import { scrollToReportsTabs } from "../../ReportsTabs";

type IncomeCardsProps = {
  statistics: Statistics;
};

export const IncomeCards: FC<IncomeCardsProps> = ({ statistics }) => {
  const actions = useUnit({ tabChanged: reportsTabsModel.tabChanged });
  const refundsId = useId();
  const netId = useId();

  return (
    <Styled.Movements>
      <Styled.StatBox>
        <Styled.GreenCard>
          <Styled.GreenCardContent>
            <Styled.GreenTitle variant="h6">
              <AttachMoney className="icon" />
              Заработок
            </Styled.GreenTitle>
            <Styled.GreenAmount variant="h4" data-testid="earnings">
              {formatCurrency(statistics.earnings, { withKopecks: true }).replace("-", "−")}
            </Styled.GreenAmount>
            <Typography variant="body2" color="textSecondary">
              {statistics.earnings < 0
                ? "Возвраты за прошлые уроки превысили заработок за период."
                : "Оплата проведённых уроков за вычетом возвратов"}
            </Typography>
          </Styled.GreenCardContent>
        </Styled.GreenCard>
      </Styled.StatBox>

      <Styled.StatBox>
        <Styled.TealCard>
          <Styled.TealCardContent>
            <Styled.TealTitle variant="h6">
              <Payments className="icon" />
              Поступления за период
            </Styled.TealTitle>
            <Styled.TealAmount variant="h4" data-testid="payments-in-range">
              {formatCurrency(statistics.paymentsInRangeSum || 0, { withKopecks: true })}
            </Styled.TealAmount>
            <Typography variant="body2" color="textSecondary">
              {formatPaymentsCount(statistics.paymentsInRangeCount || 0)} по дате получения денег
            </Typography>
            <Styled.HistoryLink
              type="button"
              onClick={() => {
                actions.tabChanged("history");
                scrollToReportsTabs();
              }}
            >
              История поступлений по дням
              <KeyboardArrowDown fontSize="small" />
            </Styled.HistoryLink>
          </Styled.TealCardContent>
        </Styled.TealCard>
      </Styled.StatBox>
      <Styled.StatBox>
        <Styled.RefundCard role="group" aria-labelledby={refundsId}>
          <Styled.TealCardContent>
            <Styled.TealTitle id={refundsId} variant="h6">
              <UndoRounded className="icon" /> Возвраты
            </Styled.TealTitle>
            <Styled.RefundAmount variant="h4">
              {formatCurrency(statistics.refundsInRangeSum, { withKopecks: true })}
            </Styled.RefundAmount>
            <Typography variant="body2" color="textSecondary">
              {pluralize(statistics.refundsInRangeCount, ["возврат", "возврата", "возвратов"])} за
              период
            </Typography>
          </Styled.TealCardContent>
        </Styled.RefundCard>
      </Styled.StatBox>
      <Styled.StatBox>
        <Styled.NetCard role="group" aria-labelledby={netId}>
          <Styled.TealCardContent>
            <Styled.TealTitle id={netId} variant="h6">
              <AccountBalanceWalletOutlined className="icon" /> После возвратов
            </Styled.TealTitle>
            <Styled.NetAmount variant="h4">
              {formatCurrency(statistics.netPaymentsInRangeSum, {
                withKopecks: true,
              }).replace("-", "−")}
            </Styled.NetAmount>
            <Typography variant="body2" color="textSecondary">
              Поступления за вычетом возвратов за период
            </Typography>
          </Styled.TealCardContent>
        </Styled.NetCard>
      </Styled.StatBox>
    </Styled.Movements>
  );
};
