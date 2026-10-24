-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "apiKeyHash" TEXT NOT NULL,
    "apiKeyPrefix" TEXT NOT NULL,
    "lastLogAt" DATETIME,
    "logCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LogEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "timestamp" DATETIME NOT NULL,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "service" TEXT NOT NULL DEFAULT 'app',
    "metadata" TEXT NOT NULL DEFAULT '{}',
    CONSTRAINT "LogEntry_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_apiKeyHash_key" ON "Workspace"("apiKeyHash");

-- CreateIndex
CREATE INDEX "LogEntry_workspaceId_timestamp_idx" ON "LogEntry"("workspaceId", "timestamp");

-- CreateIndex
CREATE INDEX "LogEntry_workspaceId_receivedAt_idx" ON "LogEntry"("workspaceId", "receivedAt");

-- CreateIndex
CREATE INDEX "LogEntry_workspaceId_level_idx" ON "LogEntry"("workspaceId", "level");

-- CreateIndex
CREATE INDEX "LogEntry_workspaceId_service_idx" ON "LogEntry"("workspaceId", "service");
