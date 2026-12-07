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

const isAboveCapacityThreshold = (activeAllocations: number, capacity: number): boolean =>
  BigInt(activeAllocations) * 10n > BigInt(capacity) * 7n;

export const TURN_CAPACITY_ALERT: AdminAlertDefinition = {
  type: "turn_capacity",
  severity: "warning",
  title: "Загрузка или отказы TURN-релея",
  check: async ({ now }) => {
    const status = await readTurnStatus(now);
    if (!status) return null;
    const {
      activeAllocations,
      totalQuota,
      maxBps,
      bpsCapacity,
      reservedAllocationCapacity,
      rejectedAllocations486,
    } = status;
    const reasons: string[] = [];
    if (activeAllocations !== null) {
      if (totalQuota && isAboveCapacityThreshold(activeAllocations, totalQuota)) {
        reasons.push(
          `Использовано более 70% общей квоты аллокаций (${activeAllocations} из ${totalQuota}).`
        );
      }
      if (
        reservedAllocationCapacity !== null &&
        isAboveCapacityThreshold(activeAllocations, reservedAllocationCapacity)
      ) {
        reasons.push(
          `Использовано более 70% расчётной ёмкости по резерву полосы (${activeAllocations} из ${reservedAllocationCapacity}).`
        );
      }
    }
    if (rejectedAllocations486) {
      reasons.push(
        `Зафиксировано отказов выделить аллокацию (код 486) за 20 минут: ${rejectedAllocations486}.`
      );
    }
    if (reasons.length > 0) return { active: true, description: reasons.join(" ") };
    const bandwidthKnown = reservedAllocationCapacity !== null || maxBps === 0 || bpsCapacity === 0;
    return activeAllocations !== null &&
      totalQuota !== null &&
      bandwidthKnown &&
      rejectedAllocations486 !== null
      ? { active: false }
      : null;
  },
};

export const CALL_ALERT_DEFINITIONS: AdminAlertDefinition[] = [
  TURN_NOT_CONFIGURED_ALERT,
  TURN_CAPACITY_ALERT,
];
