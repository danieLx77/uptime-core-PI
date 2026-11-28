CREATE TYPE "ProvisioningState" AS ENUM ('PENDING', 'COMPLETED', 'COMPENSATING', 'COMPENSATED');

CREATE TABLE "monitor_provisionings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "state" "ProvisioningState" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "reason" TEXT
);
CREATE INDEX "monitor_provisionings_state_expiresAt_idx"
    ON "monitor_provisionings" ("state", "expiresAt");

CREATE TABLE "monitor_reservations" (
    "provisioningId" TEXT NOT NULL PRIMARY KEY REFERENCES "monitor_provisionings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "intervalMinutes" INTEGER NOT NULL
);
