CREATE TABLE "OrganizationInviteProject" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',

    CONSTRAINT "OrganizationInviteProject_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrganizationInviteProject_inviteId_projectId_key" ON "OrganizationInviteProject"("inviteId", "projectId");

CREATE INDEX "OrganizationInviteProject_inviteId_idx" ON "OrganizationInviteProject"("inviteId");

ALTER TABLE "OrganizationInviteProject" ADD CONSTRAINT "OrganizationInviteProject_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "OrganizationInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrganizationInviteProject" ADD CONSTRAINT "OrganizationInviteProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
