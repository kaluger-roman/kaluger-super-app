import { prisma } from "../../lib/prisma";
import type { AdminOverviewResponse } from "../../types";
import { getCallTransportOverview } from "../callRecord";
import { MAX_TURN_STATUS_AGE_MS, readTurnStatus } from "../turnStatus";

export const getOverviewData = async (): Promise<AdminOverviewResponse> => {
  const now = new Date(Date.now());
  const [usersCount, studentsCount, lessonsCount, callTransport, turnStatus] = await Promise.all([
    prisma.user.count(),
    prisma.student.count(),
    prisma.lesson.count(),
    getCallTransportOverview(now),
    readTurnStatus(now),
  ]);
  const expiresAt = turnStatus ? Date.parse(turnStatus.collectedAt) + MAX_TURN_STATUS_AGE_MS : 0;

  return {
    usersCount,
    studentsCount,
    lessonsCount,
    serverUptime: Math.floor(process.uptime()),
    callTransport,
    // The client subtracts the HTTP round trip from the lifetime at request start.
    turnStatus:
      turnStatus && expiresAt > Date.now()
        ? { ...turnStatus, validForMs: expiresAt - now.getTime() }
        : null,
  };
};
