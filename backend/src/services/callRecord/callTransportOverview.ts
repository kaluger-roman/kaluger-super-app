import { prisma } from "../../lib/prisma";
import type { AdminCallTransportOverview } from "../../types";
import { CALL_TRANSPORT_LOOKBACK_MS, TURN_RELAY_PROTOCOL_FLAGS } from "./callRecord.constants";
import { toBitrate } from "./callRecord.helpers";

export const getCallTransportOverview = async (now: Date): Promise<AdminCallTransportOverview> => {
  const groups = await prisma.callRecord.groupBy({
    by: ["mediaRoute", "relayProtocols"],
    where: {
      status: "COMPLETED",
      endedAt: { gte: new Date(now.getTime() - CALL_TRANSPORT_LOOKBACK_MS), lte: now },
    },
    _count: { _all: true, relayMeasuredMs: true },
    _sum: { relayMeasuredMs: true, relayBytesSent: true, relayBytesReceived: true },
    _max: { relayPeakSendBps: true, relayPeakReceiveBps: true },
  });

  let completedCalls = 0;
  let knownRouteCalls = 0;
  let relayCalls = 0;
  let measuredCalls = 0;
  let measuredMs = 0n;
  let bytesSent = 0n;
  let bytesReceived = 0n;
  let peakSendBps = 0;
  let peakReceiveBps = 0;
  const relayProtocolCalls = { udp: 0, tcp: 0, tls: 0 };
  const protocols = Object.keys(TURN_RELAY_PROTOCOL_FLAGS) as (keyof typeof relayProtocolCalls)[];

  for (const group of groups) {
    const calls = group._count._all;
    completedCalls += calls;
    if (group.mediaRoute === null) continue;
    knownRouteCalls += calls;
    if (group.mediaRoute !== "RELAY") continue;
    relayCalls += calls;
    for (const protocol of protocols) {
      if ((group.relayProtocols ?? 0) & TURN_RELAY_PROTOCOL_FLAGS[protocol]) {
        relayProtocolCalls[protocol] += calls;
      }
    }

    measuredCalls += group._count.relayMeasuredMs;
    measuredMs += group._sum.relayMeasuredMs ?? 0n;
    bytesSent += group._sum.relayBytesSent ?? 0n;
    bytesReceived += group._sum.relayBytesReceived ?? 0n;
    peakSendBps = Math.max(peakSendBps, group._max.relayPeakSendBps ?? 0);
    peakReceiveBps = Math.max(peakReceiveBps, group._max.relayPeakReceiveBps ?? 0);
  }

  return {
    completedCalls,
    knownRouteCalls,
    relayCalls,
    routeCoverage: completedCalls > 0 ? knownRouteCalls / completedCalls : null,
    relayShare: knownRouteCalls > 0 ? relayCalls / knownRouteCalls : null,
    relayProtocolCalls,
    relayBitrate: {
      measuredCalls,
      averageSendBps: measuredMs > 0n ? toBitrate(bytesSent, measuredMs) : null,
      averageReceiveBps: measuredMs > 0n ? toBitrate(bytesReceived, measuredMs) : null,
      peakSendBps: measuredMs > 0n ? peakSendBps : null,
      peakReceiveBps: measuredMs > 0n ? peakReceiveBps : null,
    },
  };
};
