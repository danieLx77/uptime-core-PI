CREATE TYPE "AlertEnrollmentState" AS ENUM ('ACTIVE', 'REJECTED', 'CANCELLED');

CREATE TABLE "alert_enrollments" (
    "monitorId" TEXT NOT NULL PRIMARY KEY,
    "state" "AlertEnrollmentState" NOT NULL,
    "channel" TEXT
);

CREATE TABLE "outbox_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sequence" BIGSERIAL NOT NULL UNIQUE,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3)
);
CREATE INDEX "outbox_events_publishedAt_sequence_idx" ON "outbox_events" ("publishedAt", "sequence");
