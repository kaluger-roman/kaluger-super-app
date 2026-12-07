import type { Request } from "express";
import type { TurnRelayProtocol } from "./call";

export type AdminJwtPayload = {
  email: string;
  isAdmin: true;
};

export type AdminRequest = Request & {
  admin?: AdminJwtPayload;
};

export type AdminLoginDto = {
  email: string;
  password: string;
};

export type AdminCallTransportOverview = {
  completedCalls: number;
  knownRouteCalls: number;
  relayCalls: number;
  routeCoverage: number | null;
  relayShare: number | null;
  relayProtocolCalls: Record<TurnRelayProtocol, number>;
  relayBitrate: {
    measuredCalls: number;
    averageSendBps: number | null;
    averageReceiveBps: number | null;
    peakSendBps: number | null;
    peakReceiveBps: number | null;
  };
};

export type TurnStatus = {
  collectedAt: string;
  activeAllocations: number | null;
  totalQuota: number | null;
  maxBps: number | null;
  bpsCapacity: number | null;
  reservedAllocationCapacity: number | null;
  rejectedAllocations486: number | null;
  linkTraffic?: {
    rxBps: number;
    txBps: number;
    rxCapacityBps: number;
    txCapacityBps: number;
    windowSeconds: number;
  };
};

export type AdminOverviewResponse = {
  usersCount: number;
  studentsCount: number;
  lessonsCount: number;
  serverUptime: number;
  callTransport: AdminCallTransportOverview;
  turnStatus: (TurnStatus & { validForMs: number }) | null;
};
