-- AlterEnum
ALTER TYPE "TicketChange" ADD VALUE 'CHECKED_IN';

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "checkInId" TEXT,
ADD COLUMN     "checkedInAt" TIMESTAMPTZ(3);
