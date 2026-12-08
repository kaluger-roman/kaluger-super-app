import type { FC } from "react";

import type { AdminOverviewResponse } from "@shared";

import { formatAllocationQuota, formatCount } from "../../OverviewSection.helpers";
import * as Styled from "../../OverviewSection.styled";

type TurnStatusSectionProps = {
  turnStatus: AdminOverviewResponse["turnStatus"];
};

export const TurnStatusSection: FC<TurnStatusSectionProps> = ({ turnStatus }) => (
  <Styled.StyledMonitoring aria-labelledby="admin-turn-status-heading">
    <Styled.StyledHeading id="admin-turn-status-heading">
      Состояние TURN-сервера
    </Styled.StyledHeading>
    {turnStatus ? (
      <Styled.StyledCard>
        <Styled.StyledMetrics>
          <div>
            <dt>Активные аллокации</dt>
            <dd>{formatCount(turnStatus.activeAllocations)}</dd>
          </div>
          <div>
            <dt>Общая квота аллокаций</dt>
            <dd>{formatAllocationQuota(turnStatus.totalQuota)}</dd>
          </div>
          {turnStatus.reservedAllocationCapacity !== null && (
            <div>
              <dt>Расчётная ёмкость по резерву полосы</dt>
              <dd>{formatCount(turnStatus.reservedAllocationCapacity)}</dd>
            </div>
          )}
          <div>
            <dt>Зафиксированные отказы 486 за 20 минут</dt>
            <dd>{formatCount(turnStatus.rejectedAllocations486)}</dd>
          </div>
        </Styled.StyledMetrics>
      </Styled.StyledCard>
    ) : (
      <Styled.StyledLabel>Нет данных</Styled.StyledLabel>
    )}
  </Styled.StyledMonitoring>
);
