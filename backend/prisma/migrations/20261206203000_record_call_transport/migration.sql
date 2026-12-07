CREATE TYPE "CallMediaRoute" AS ENUM ('DIRECT', 'RELAY');

ALTER TABLE "call_records"
ADD COLUMN "mediaRoute" "CallMediaRoute",
ADD COLUMN "relayProtocols" INTEGER,
ADD COLUMN "relayMeasuredMs" BIGINT,
ADD COLUMN "relayBytesSent" BIGINT,
ADD COLUMN "relayBytesReceived" BIGINT,
ADD COLUMN "relayPeakSendBps" INTEGER,
ADD COLUMN "relayPeakReceiveBps" INTEGER;

CREATE INDEX "call_records_status_endedAt_idx" ON "call_records"("status", "endedAt");
