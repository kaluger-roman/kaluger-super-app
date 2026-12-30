-- Legacy URL identities are populated in bounded batches by the application using the URL parser.
ALTER TABLE "push_subscriptions" ADD COLUMN "endpointIdentity" TEXT;
CREATE INDEX "push_subscriptions_endpointIdentity_idx" ON "push_subscriptions"("endpointIdentity");

-- Keep the latest browser generation even when its live subscription has been removed.
CREATE TABLE "push_endpoint_epochs" (
    "identity" TEXT NOT NULL,
    "epoch" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "push_endpoint_epochs_pkey" PRIMARY KEY ("identity")
);
