import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { TurnStatus } from "../../types";
import {
  MAX_LINK_TRAFFIC_WINDOW_SECONDS,
  MAX_TURN_STATUS_AGE_MS,
  MAX_TURN_STATUS_BYTES,
  MAX_TURN_STATUS_CLOCK_SKEW_MS,
  MIN_LINK_TRAFFIC_WINDOW_SECONDS,
} from "./turnStatus.constants";

const toCount = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

const parseLinkTraffic = (value: unknown): TurnStatus["linkTraffic"] => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const traffic = value as Record<string, unknown>;
  const rxBps = toCount(traffic.rxBps);
  const txBps = toCount(traffic.txBps);
  const rxCapacityBps = toCount(traffic.rxCapacityBps);
  const txCapacityBps = toCount(traffic.txCapacityBps);
  const windowSeconds = toCount(traffic.windowSeconds);
  if (
    rxBps === null ||
    txBps === null ||
    !rxCapacityBps ||
    !txCapacityBps ||
    windowSeconds === null ||
    windowSeconds < MIN_LINK_TRAFFIC_WINDOW_SECONDS ||
    windowSeconds > MAX_LINK_TRAFFIC_WINDOW_SECONDS
  ) {
    return undefined;
  }
  return { rxBps, txBps, rxCapacityBps, txCapacityBps, windowSeconds };
};

const parseStatus = (value: unknown, now: Date): TurnStatus | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const status = value as Record<string, unknown>;
  if (status.version !== 1 || typeof status.collectedAt !== "string") return null;
  const collectedAtMs = Date.parse(status.collectedAt);
  const age = now.getTime() - collectedAtMs;
  if (
    !Number.isFinite(age) ||
    age < -MAX_TURN_STATUS_CLOCK_SKEW_MS ||
    age > MAX_TURN_STATUS_AGE_MS
  ) {
    return null;
  }

  const maxBps = toCount(status.maxBps);
  const bpsCapacity = toCount(status.bpsCapacity);
  const linkTraffic = parseLinkTraffic(status.linkTraffic);
  return {
    collectedAt: new Date(collectedAtMs).toISOString(),
    activeAllocations: toCount(status.activeAllocations),
    totalQuota: toCount(status.totalQuota),
    maxBps,
    bpsCapacity,
    reservedAllocationCapacity: maxBps && bpsCapacity ? Math.floor(bpsCapacity / maxBps) : null,
    rejectedAllocations486: toCount(status.rejectedAllocations486),
    ...(linkTraffic ? { linkTraffic } : {}),
  };
};

export const readTurnStatus = async (now: Date): Promise<TurnStatus | null> => {
  const path = process.env.TURN_STATUS_FILE?.trim();
  if (!path) return null;
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size === 0 || stat.size > MAX_TURN_STATUS_BYTES) return null;
      const buffer = Buffer.alloc(MAX_TURN_STATUS_BYTES + 1);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== stat.size) return null;
      return parseStatus(JSON.parse(buffer.toString("utf8", 0, bytesRead)), now);
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
};
