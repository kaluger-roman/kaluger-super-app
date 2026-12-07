import type { FC } from "react";

import type { AdminOverviewResponse } from "@shared";

import { formatBitratePair } from "../../OverviewSection.helpers";
import * as Styled from "../../OverviewSection.styled";

type ServerLinkTrafficProps = {
  traffic: NonNullable<AdminOverviewResponse["turnStatus"]>["linkTraffic"];
};

export const ServerLinkTraffic: FC<ServerLinkTrafficProps> = ({ traffic }) => (
  <Styled.StyledMonitoring aria-labelledby="admin-server-link-heading">
    <Styled.StyledHeading id="admin-server-link-heading">
      Загрузка сети сервера
    </Styled.StyledHeading>
    {traffic ? (
      <Styled.StyledCard>
        <Styled.StyledLabel>
          Среднее за {traffic.windowSeconds} с / ёмкость канала
        </Styled.StyledLabel>
        <Styled.StyledMetrics>
          <div>
            <dt>Входящий трафик</dt>
            <dd>{formatBitratePair(traffic.rxBps, traffic.rxCapacityBps)}</dd>
          </div>
          <div>
            <dt>Исходящий трафик</dt>
            <dd>{formatBitratePair(traffic.txBps, traffic.txCapacityBps)}</dd>
          </div>
        </Styled.StyledMetrics>
      </Styled.StyledCard>
    ) : (
      <Styled.StyledLabel>Нет данных</Styled.StyledLabel>
    )}
  </Styled.StyledMonitoring>
);
