-- The browser's clock may differ from the database clock. Retain the fence for
-- the maximum accepted generation window and the lifetime of an older session.
ALTER TABLE "push_endpoint_epochs" ADD COLUMN "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "push_endpoint_epochs_recordedAt_idx" ON "push_endpoint_epochs"("recordedAt");
