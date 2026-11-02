CREATE TABLE "ProbeCheck" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'GET',
    "url" TEXT NOT NULL,
    "headers" TEXT NOT NULL DEFAULT '{}',
    "expectedStatus" INTEGER NOT NULL DEFAULT 200,
    "intervalSeconds" INTEGER NOT NULL DEFAULT 300,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMP(3),
    "lastOk" BOOLEAN,
    "lastStatusCode" INTEGER,
    "lastDurationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProbeCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProbeCheck_projectId_idx" ON "ProbeCheck"("projectId");

CREATE INDEX "ProbeCheck_enabled_lastRunAt_idx" ON "ProbeCheck"("enabled", "lastRunAt");

ALTER TABLE "ProbeCheck" ADD CONSTRAINT "ProbeCheck_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PressureRun" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "concurrency" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "requests" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "p50" DOUBLE PRECISION,
    "p95" DOUBLE PRECISION,
    "rps" DOUBLE PRECISION,
    "breakingAt" INTEGER,
    "summary" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "PressureRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PressureRun_projectId_createdAt_idx" ON "PressureRun"("projectId", "createdAt");

ALTER TABLE "PressureRun" ADD CONSTRAINT "PressureRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PressureRun" ADD CONSTRAINT "PressureRun_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "ProbeCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DeployScan" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "items" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeployScan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeployScan_projectId_createdAt_idx" ON "DeployScan"("projectId", "createdAt");

ALTER TABLE "DeployScan" ADD CONSTRAINT "DeployScan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DeployScan" ADD CONSTRAINT "DeployScan_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "ProbeCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
