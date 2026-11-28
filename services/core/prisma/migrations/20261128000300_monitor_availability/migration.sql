CREATE TABLE "monitor_availability" (
    "monitorId" TEXT PRIMARY KEY REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "totalChecks" INTEGER NOT NULL,
    "successfulChecks" INTEGER NOT NULL,
    "responseTimeSumMs" BIGINT NOT NULL,
    "lastExecutionId" TEXT NOT NULL,
    "lastCheckedAt" TIMESTAMP(3) NOT NULL,
    "lastSuccess" BOOLEAN NOT NULL,
    "lastStatusCode" INTEGER,
    "lastResponseTimeMs" INTEGER NOT NULL
);

CREATE TABLE "projected_checks" (
    "executionId" TEXT PRIMARY KEY,
    "monitorId" TEXT NOT NULL REFERENCES "monitors"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "projected_checks_monitorId_idx" ON "projected_checks" ("monitorId");
