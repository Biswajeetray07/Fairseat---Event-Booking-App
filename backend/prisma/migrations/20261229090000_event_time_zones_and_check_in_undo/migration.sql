-- AlterEnum
ALTER TYPE "TicketChange" ADD VALUE 'CHECK_IN_UNDONE';

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "salesPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- AlterTable
ALTER TABLE "ticket_returns" ADD COLUMN     "withdrawnAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "tickets_checkInId_idx" ON "tickets"("checkInId");
