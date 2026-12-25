-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('VALID', 'RETURNED');

-- AlterEnum
ALTER TYPE "RefundReason" ADD VALUE 'OFFER_OVER';
ALTER TYPE "RefundReason" ADD VALUE 'TICKET_RETURNED';

-- AlterEnum
ALTER TYPE "ReturnOfferStatus" ADD VALUE 'BOUGHT';

-- AlterEnum
ALTER TYPE "TicketChange" ADD VALUE 'RETURNED';

-- AlterEnum
ALTER TYPE "TicketReturnStatus" ADD VALUE 'SOLD';

-- DropIndex
DROP INDEX "refunds_paymentId_key";

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN "ticketId" TEXT;

-- AlterTable
ALTER TABLE "return_offers" ADD COLUMN "bookingId" TEXT;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN "status" "TicketStatus" NOT NULL DEFAULT 'VALID';

-- CreateIndex
CREATE UNIQUE INDEX "refunds_ticketId_key" ON "refunds"("ticketId");

-- CreateIndex
CREATE INDEX "refunds_paymentId_idx" ON "refunds"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "return_offers_bookingId_key" ON "return_offers"("bookingId");

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_offers" ADD CONSTRAINT "return_offers_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma cannot describe this one, so it is written by hand. A payment can now have one refund for
-- each returned ticket, but still at most one refund of the whole amount.
CREATE UNIQUE INDEX "refunds_one_whole_per_payment"
    ON "refunds"("paymentId")
    WHERE "ticketId" IS NULL;
