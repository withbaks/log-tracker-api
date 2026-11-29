ALTER TABLE "Project" ADD COLUMN "readKeyHash" TEXT;
ALTER TABLE "Project" ADD COLUMN "readKeyPrefix" TEXT;
ALTER TABLE "Project" ADD COLUMN "readKeyCreatedAt" TIMESTAMP(3);
ALTER TABLE "Project" ADD COLUMN "readKeyLastUsedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Project_readKeyHash_key" ON "Project"("readKeyHash");
