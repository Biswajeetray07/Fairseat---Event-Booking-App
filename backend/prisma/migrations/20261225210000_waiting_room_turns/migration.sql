-- CreateEnum
CREATE TYPE "WaitingRoomStatus" AS ENUM ('WAITING', 'INVITED', 'INSIDE', 'LEFT');

-- AlterTable
ALTER TABLE "waiting_room_entries" ADD COLUMN     "expiresAt" TIMESTAMPTZ(3),
ADD COLUMN     "place" INTEGER,
ADD COLUMN     "status" "WaitingRoomStatus" NOT NULL DEFAULT 'WAITING';

-- CreateTable
CREATE TABLE "leases" (
    "name" TEXT NOT NULL,
    "holder" TEXT NOT NULL,
    "token" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leases_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "events_waitingRoom_salesOpenAt_idx" ON "events"("waitingRoom", "salesOpenAt");

-- CreateIndex
CREATE INDEX "waiting_room_entries_eventId_status_place_idx" ON "waiting_room_entries"("eventId", "status", "place");

-- CreateIndex
CREATE UNIQUE INDEX "waiting_room_entries_eventId_place_key" ON "waiting_room_entries"("eventId", "place");
