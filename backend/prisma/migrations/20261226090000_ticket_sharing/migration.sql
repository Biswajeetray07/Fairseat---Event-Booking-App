-- CreateEnum
CREATE TYPE "TicketChange" AS ENUM ('ISSUED', 'CLAIMED');

-- CreateTable
CREATE TABLE "ticket_history" (
    "id" SERIAL NOT NULL,
    "ticketId" TEXT NOT NULL,
    "change" "TicketChange" NOT NULL,
    "userId" TEXT NOT NULL,
    "qrVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_transfers" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMPTZ(3),
    "claimedAt" TIMESTAMPTZ(3),
    "claimedById" TEXT,

    CONSTRAINT "ticket_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ticket_history_ticketId_id_idx" ON "ticket_history"("ticketId", "id");

-- CreateIndex
CREATE INDEX "ticket_history_userId_idx" ON "ticket_history"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_transfers_tokenHash_key" ON "ticket_transfers"("tokenHash");

-- CreateIndex
CREATE INDEX "ticket_transfers_ticketId_idx" ON "ticket_transfers"("ticketId");

-- CreateIndex
CREATE INDEX "ticket_transfers_claimedById_idx" ON "ticket_transfers"("claimedById");

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_history" ADD CONSTRAINT "ticket_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_transfers" ADD CONSTRAINT "ticket_transfers_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_transfers" ADD CONSTRAINT "ticket_transfers_claimedById_fkey" FOREIGN KEY ("claimedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma cannot describe the rest, so it is written by hand.

-- A ticket has at most one link that can still be claimed. It may have run out already.
CREATE UNIQUE INDEX "ticket_transfers_one_open_per_ticket"
    ON "ticket_transfers"("ticketId")
    WHERE "claimedAt" IS NULL AND "cancelledAt" IS NULL;

-- The history can only grow. Rows only go away together with their ticket.
CREATE FUNCTION refuse_ticket_history_update() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'The history of a ticket cannot be changed';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ticket_history_append_only"
    BEFORE UPDATE ON "ticket_history"
    FOR EACH ROW EXECUTE FUNCTION refuse_ticket_history_update();

-- Tickets from before this migration have never changed hands
INSERT INTO "ticket_history" ("ticketId", "change", "userId", "qrVersion", "createdAt")
SELECT "id", 'ISSUED', "ownerId", "qrVersion", "createdAt" FROM "tickets";
