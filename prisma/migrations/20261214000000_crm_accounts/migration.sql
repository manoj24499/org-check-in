-- CRM foundation + Accounts. Additive only: one new column (off by default) and three new tables.
CREATE TYPE "CrmRecordStatus" AS ENUM ('ACTIVE', 'INACTIVE');

ALTER TABLE "Organization" ADD COLUMN "crmEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "CrmCounter" (
  "organizationId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "value" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CrmCounter_pkey" PRIMARY KEY ("organizationId", "key")
);

CREATE TABLE "CrmAccount" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "accountNumber" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "industry" TEXT,
  "website" TEXT,
  "email" TEXT,
  "phone" TEXT,
  "address" TEXT,
  "status" "CrmRecordStatus" NOT NULL DEFAULT 'ACTIVE',
  "ownerId" TEXT,
  "createdByName" TEXT,
  "updatedByName" TEXT,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CrmAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CrmAuditLog" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "changes" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CrmAccount_organizationId_accountNumber_key" ON "CrmAccount"("organizationId", "accountNumber");
CREATE INDEX "CrmAccount_organizationId_archivedAt_name_idx" ON "CrmAccount"("organizationId", "archivedAt", "name");
CREATE INDEX "CrmAccount_organizationId_ownerId_idx" ON "CrmAccount"("organizationId", "ownerId");
CREATE INDEX "CrmAuditLog_organizationId_entity_recordId_createdAt_idx" ON "CrmAuditLog"("organizationId", "entity", "recordId", "createdAt");

ALTER TABLE "CrmCounter" ADD CONSTRAINT "CrmCounter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrmAccount" ADD CONSTRAINT "CrmAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrmAccount" ADD CONSTRAINT "CrmAccount_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CrmAuditLog" ADD CONSTRAINT "CrmAuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
