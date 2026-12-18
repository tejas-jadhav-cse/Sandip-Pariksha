-- Phase 2 §G4.5 (D-135): unhandled server errors, newest 1,000 kept.
CREATE TABLE "ServerError" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "service" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "method" TEXT,
    "requestId" TEXT,
    "digest" TEXT,
    "message" TEXT NOT NULL,
    "stack" TEXT,

    CONSTRAINT "ServerError_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ServerError_at_idx" ON "ServerError"("at");
