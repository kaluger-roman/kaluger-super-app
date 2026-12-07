import { isPublicProductionServer } from "../../utils";
import type { AdminAlertDefinition } from "../adminAlerts";
import { isTurnConfigured } from "../callSignaling";
import { readTurnStatus } from "../turnStatus";

export const TURN_NOT_CONFIGURED_ALERT: AdminAlertDefinition = {
  type: "turn_not_configured",
  severity: "warning",
  title: "TURN-релей для видеозвонков не настроен",
  check: async () =>
    isPublicProductionServer() && !isTurnConfigured()
      ? {
          active: true,
          description:
            "В backend/.env не задан TURN_URL или TURN_SECRET: видеозвонки идут только через STUN, " +
            "и собеседники за строгим NAT или корпоративным файрволом не могут соединиться. " +
            "Настройка coturn: docs/ops/turn-relay.md.",
        }
      : { active: false },
};

const isAboveCapacityThreshold = (used: number, capacity: number): boolean =>
  BigInt(used) * 10n > BigInt(capacity) * 7n;

export const TURN_CAPACITY_ALERT: AdminAlertDefinition = {
  type: "turn_capacity",
  severity: "warning",
  title: "Квота аллокаций TURN",
  check: async ({ now }) => {
    const status = await readTurnStatus(now);
    if (!status) return null;
    const { activeAllocations, totalQuota, rejectedAllocations486 } = status;
    const reasons: string[] = [];
    if (
      activeAllocations !== null &&
      totalQuota &&
      isAboveCapacityThreshold(activeAllocations, totalQuota)
    ) {
      reasons.push(
        `Использовано более 70% общей квоты аллокаций (${activeAllocations} из ${totalQuota}).`
      );
    }
    if (rejectedAllocations486) {
      reasons.push(
        `Зафиксировано отказов выделить аллокацию (код 486) за 20 минут: ${rejectedAllocations486}.`
      );
    }
    if (reasons.length > 0) return { active: true, description: reasons.join(" ") };
    return activeAllocations !== null && totalQuota !== null && rejectedAllocations486 !== null
      ? { active: false }
      : null;
  },
};

const megabitsFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

const formatUsage = (used: number, capacity: number): string =>
  `${megabitsFormat.format(used / 1_000_000)} из ${megabitsFormat.format(capacity / 1_000_000)} Мбит/с`;

export const TURN_LINK_LOAD_ALERT: AdminAlertDefinition = {
  type: "turn_link_load",
  severity: "warning",
  title: "Высокая загрузка сетевого канала сервера",
  check: async ({ now }) => {
    const traffic = (await readTurnStatus(now))?.linkTraffic;
    if (!traffic) return null;
    const { rxBps, txBps, rxCapacityBps, txCapacityBps, windowSeconds } = traffic;
    const reasons: string[] = [];
    if (isAboveCapacityThreshold(rxBps, rxCapacityBps)) {
      reasons.push(`Входящий трафик: ${formatUsage(rxBps, rxCapacityBps)}.`);
    }
    if (isAboveCapacityThreshold(txBps, txCapacityBps)) {
      reasons.push(`Исходящий трафик: ${formatUsage(txBps, txCapacityBps)}.`);
    }
    return reasons.length
      ? {
          active: true,
          description: `Средняя загрузка за ${windowSeconds} с выше 70%. ${reasons.join(" ")}`,
        }
      : { active: false };
  },
};

export const CALL_ALERT_DEFINITIONS: AdminAlertDefinition[] = [
  TURN_NOT_CONFIGURED_ALERT,
  TURN_CAPACITY_ALERT,
  TURN_LINK_LOAD_ALERT,
];
