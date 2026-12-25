-- CreateEnum
CREATE TYPE "ReturnOfferStatus" AS ENUM ('OFFERED', 'DECLINED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "WaitlistStatus" ADD VALUE 'MISSED';

-- CreateTable
CREATE TABLE "return_offers" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "entryId" INTEGER NOT NULL,
    "status" "ReturnOfferStatus" NOT NULL DEFAULT 'OFFERED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "emailedAt" TIMESTAMPTZ(3),
    "nextEmailAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "return_offers_returnId_idx" ON "return_offers"("returnId");

-- CreateIndex
CREATE INDEX "return_offers_entryId_idx" ON "return_offers"("entryId");

-- CreateIndex
CREATE INDEX "return_offers_status_expiresAt_idx" ON "return_offers"("status", "expiresAt");

-- AddForeignKey
ALTER TABLE "return_offers" ADD CONSTRAINT "return_offers_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "ticket_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_offers" ADD CONSTRAINT "return_offers_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "waitlist_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma cannot describe these two, so they are written by hand. They are the last line of defence:
-- a ticket is offered to one person at a time, and a person decides about one ticket at a time.
CREATE UNIQUE INDEX "return_offers_one_open_per_return"
    ON "return_offers"("returnId")
    WHERE "status" = 'OFFERED';

CREATE UNIQUE INDEX "return_offers_one_open_per_person"
    ON "return_offers"("entryId")
    WHERE "status" = 'OFFERED';
