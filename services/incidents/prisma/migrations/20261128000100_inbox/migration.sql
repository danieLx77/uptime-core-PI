CREATE TABLE "processed_checks" (
    "executionId" TEXT NOT NULL PRIMARY KEY,
    "incidentId" TEXT,
    "stateChanged" BOOLEAN NOT NULL
);
