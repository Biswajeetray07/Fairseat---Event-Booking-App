-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('WAITING', 'LEFT');

-- CreateEnum
CREATE TYPE "TicketReturnStatus" AS ENUM ('LISTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" SERIAL NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'WAITING',

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_returns" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "status" "TicketReturnStatus" NOT NULL DEFAULT 'LISTED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ticket_returns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "waitlist_entries_eventId_status_joinedAt_id_idx" ON "waitlist_entries"("eventId", "status", "joinedAt", "id");

-- CreateIndex
CREATE INDEX "waitlist_entries_userId_idx" ON "waitlist_entries"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_eventId_userId_key" ON "waitlist_entries"("eventId", "userId");

-- CreateIndex
CREATE INDEX "ticket_returns_ticketId_idx" ON "ticket_returns"("ticketId");

-- CreateIndex
CREATE INDEX "ticket_returns_sellerId_idx" ON "ticket_returns"("sellerId");

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_returns" ADD CONSTRAINT "ticket_returns_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_returns" ADD CONSTRAINT "ticket_returns_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma cannot describe this one, so it is written by hand: a ticket is on offer at most once.
CREATE UNIQUE INDEX "ticket_returns_one_listed_per_ticket"
    ON "ticket_returns"("ticketId")
    WHERE "status" = 'LISTED';
