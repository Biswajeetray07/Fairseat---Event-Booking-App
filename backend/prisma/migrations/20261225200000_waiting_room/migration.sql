-- AlterTable
ALTER TABLE "events" ADD COLUMN     "waitingRoom" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "waiting_room_entries" (
    "id" SERIAL NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waiting_room_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "waiting_room_entries_userId_idx" ON "waiting_room_entries"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "waiting_room_entries_eventId_userId_key" ON "waiting_room_entries"("eventId", "userId");

-- AddForeignKey
ALTER TABLE "waiting_room_entries" ADD CONSTRAINT "waiting_room_entries_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waiting_room_entries" ADD CONSTRAINT "waiting_room_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
