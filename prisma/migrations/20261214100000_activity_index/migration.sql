-- The activity map groups a student's submitted attempts by day (v2 §1.4).
CREATE INDEX "Attempt_userId_submittedAt_idx" ON "Attempt"("userId", "submittedAt");
