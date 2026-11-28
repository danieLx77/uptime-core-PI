CREATE TABLE "outbox_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sequence" BIGSERIAL NOT NULL UNIQUE,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3)
);
CREATE INDEX "outbox_events_publishedAt_sequence_idx" ON "outbox_events" ("publishedAt", "sequence");
