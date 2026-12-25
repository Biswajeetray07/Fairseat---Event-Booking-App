-- CreateEnum
CREATE TYPE "EmailKind" AS ENUM ('TICKET_OFFER', 'TICKET_SOLD', 'PAYMENT_REFUNDED');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('WAITING', 'SENT', 'SKIPPED', 'FAILED');

-- CreateTable
CREATE TABLE "outbox_emails" (
    "id" TEXT NOT NULL,
    "kind" "EmailKind" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'WAITING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "outbox_emails_status_nextAttemptAt_idx" ON "outbox_emails"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_emails_kind_subjectId_key" ON "outbox_emails"("kind", "subjectId");

-- Emails about offers that were still due move to the new table
INSERT INTO "outbox_emails" ("id", "kind", "subjectId", "nextAttemptAt")
SELECT gen_random_uuid()::text, 'TICKET_OFFER', "id", "nextEmailAt"
FROM "return_offers"
WHERE "status" = 'OFFERED' AND "emailedAt" IS NULL;

-- AlterTable
ALTER TABLE "return_offers" DROP COLUMN "emailedAt",
DROP COLUMN "nextEmailAt";
