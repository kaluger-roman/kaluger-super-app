ALTER TABLE "push_subscriptions" ADD COLUMN "bindingEpoch" TIMESTAMP(3);
-- Earlier rows have not proved the new session-ordering contract. Account preferences remain.
UPDATE "push_subscriptions" SET "newsProtocol" = 0;
