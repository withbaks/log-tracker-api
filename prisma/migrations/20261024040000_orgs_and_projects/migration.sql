PRAGMA foreign_keys=OFF;

DROP TABLE IF EXISTS "LogEntry";
DROP TABLE IF EXISTS "Workspace";

CREATE TABLE "Organization" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "accessKeyHash" TEXT NOT NULL,
    "accessKeyPrefix" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "Organization_accessKeyHash_key" ON "Organization"("accessKeyHash");

CREATE TABLE "Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "apiKeyHash" TEXT NOT NULL,
    "apiKeyPrefix" TEXT NOT NULL,
    "lastLogAt" DATETIME,
    "logCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Project_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Project_apiKeyHash_key" ON "Project"("apiKeyHash");
CREATE INDEX "Project_organizationId_idx" ON "Project"("organizationId");

CREATE TABLE "LogEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "timestamp" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "service" TEXT NOT NULL DEFAULT 'app',
    "metadata" TEXT NOT NULL DEFAULT '{}',
    CONSTRAINT "LogEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LogEntry_projectId_timestamp_idx" ON "LogEntry"("projectId", "timestamp");
CREATE INDEX "LogEntry_projectId_receivedAt_idx" ON "LogEntry"("projectId", "receivedAt");
CREATE INDEX "LogEntry_projectId_level_idx" ON "LogEntry"("projectId", "level");
CREATE INDEX "LogEntry_projectId_service_idx" ON "LogEntry"("projectId", "service");

PRAGMA foreign_keys=ON;
