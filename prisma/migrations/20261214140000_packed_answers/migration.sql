-- v2 §7: answers packed into the attempt once it is submitted and scored,
-- and the counts kept when old integrity events are pruned.
ALTER TABLE "Attempt" ADD COLUMN "answers" JSONB;
ALTER TABLE "Attempt" ADD COLUMN "prunedEvents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attempt" ADD COLUMN "prunedWarnings" INTEGER NOT NULL DEFAULT 0;

-- The retention job looks events and audit rows up by age.
CREATE INDEX "IntegrityEvent_at_idx" ON "IntegrityEvent"("at");
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at");
