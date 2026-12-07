import type { FC } from "react";

import { useGate, useUnit } from "effector-react";

import { adminDataModel } from "@features/admin";

import { ActiveAlertsBanner, ServerLinkTraffic, TurnStatusSection } from "./components";
import {
  formatBitratePair,
  formatCount,
  formatShare,
  formatTurnBitrateLimit,
  formatUptime,
} from "./OverviewSection.helpers";
import * as Styled from "./OverviewSection.styled";

export const OverviewSection: FC = () => {
  useGate(adminDataModel.AdminOverviewGate);
  const overview = useUnit(adminDataModel.$overview);

  if (!overview) return null;
  const { callTransport, turnStatus } = overview;

  return (
    <>
      <ActiveAlertsBanner />
      <Styled.StyledGrid>
        <Styled.StyledCard>
          <Styled.StyledValue>{overview.usersCount}</Styled.StyledValue>
          <Styled.StyledLabel>Пользователей</Styled.StyledLabel>
        </Styled.StyledCard>
        <Styled.StyledCard>
          <Styled.StyledValue>{overview.studentsCount}</Styled.StyledValue>
          <Styled.StyledLabel>Студентов</Styled.StyledLabel>
        </Styled.StyledCard>
        <Styled.StyledCard>
          <Styled.StyledValue>{overview.lessonsCount}</Styled.StyledValue>
          <Styled.StyledLabel>Уроков</Styled.StyledLabel>
        </Styled.StyledCard>
        <Styled.StyledCard>
          <Styled.StyledValue>{formatUptime(overview.serverUptime)}</Styled.StyledValue>
          <Styled.StyledLabel>Аптайм сервера</Styled.StyledLabel>
        </Styled.StyledCard>
      </Styled.StyledGrid>
      <Styled.StyledMonitoring aria-labelledby="admin-call-transport-heading">
        <Styled.StyledHeading id="admin-call-transport-heading">
          Маршруты звонков за последние 7 дней
        </Styled.StyledHeading>
        {callTransport ? (
          <Styled.StyledGrid>
            <Styled.StyledCard>
              <Styled.StyledValue>{formatShare(callTransport.routeCoverage)}</Styled.StyledValue>
              <Styled.StyledLabel>
                Маршрут известен у {callTransport.knownRouteCalls} из {callTransport.completedCalls}{" "}
                звонков
              </Styled.StyledLabel>
            </Styled.StyledCard>
            <Styled.StyledCard>
              <Styled.StyledValue>{formatShare(callTransport.relayShare)}</Styled.StyledValue>
              <Styled.StyledLabel>
                Через TURN прошли {callTransport.relayCalls} из {callTransport.knownRouteCalls}{" "}
                звонков
              </Styled.StyledLabel>
            </Styled.StyledCard>
            <Styled.StyledCard>
              <Styled.StyledMetrics aria-label="Протоколы TURN, число звонков">
                <div>
                  <dt>UDP</dt>
                  <dd>{formatCount(callTransport.relayProtocolCalls.udp)}</dd>
                </div>
                <div>
                  <dt>TCP</dt>
                  <dd>{formatCount(callTransport.relayProtocolCalls.tcp)}</dd>
                </div>
                <div>
                  <dt>TLS</dt>
                  <dd>{formatCount(callTransport.relayProtocolCalls.tls)}</dd>
                </div>
              </Styled.StyledMetrics>
              <Styled.StyledLabel>Протоколы TURN, число звонков</Styled.StyledLabel>
            </Styled.StyledCard>
          </Styled.StyledGrid>
        ) : (
          <Styled.StyledLabel>Нет данных</Styled.StyledLabel>
        )}
      </Styled.StyledMonitoring>
      {callTransport && (
        <Styled.StyledMonitoring aria-labelledby="admin-relay-bitrate-heading">
          <Styled.StyledHeading id="admin-relay-bitrate-heading">
            Битрейт через TURN
          </Styled.StyledHeading>
          <Styled.StyledCard>
            <Styled.StyledMetrics>
              <div>
                <dt>Исходящий, средний / пик</dt>
                <dd>
                  {formatBitratePair(
                    callTransport.relayBitrate.averageSendBps,
                    callTransport.relayBitrate.peakSendBps
                  )}
                </dd>
              </div>
              <div>
                <dt>Входящий, средний / пик</dt>
                <dd>
                  {formatBitratePair(
                    callTransport.relayBitrate.averageReceiveBps,
                    callTransport.relayBitrate.peakReceiveBps
                  )}
                </dd>
              </div>
              <div>
                <dt>Лимит TURN на направление</dt>
                <dd>{formatTurnBitrateLimit(turnStatus?.maxBps)}</dd>
              </div>
              <div>
                <dt>Звонков с замерами</dt>
                <dd>{formatCount(callTransport.relayBitrate.measuredCalls)}</dd>
              </div>
            </Styled.StyledMetrics>
          </Styled.StyledCard>
        </Styled.StyledMonitoring>
      )}
      <TurnStatusSection turnStatus={turnStatus} />
      <ServerLinkTraffic traffic={turnStatus?.linkTraffic} />
    </>
  );
};
