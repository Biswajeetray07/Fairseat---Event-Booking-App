-- Written by hand, because Prisma's schema cannot describe these rules.

-- The naive version could book one seat many times, which the rules below do not allow.
-- Nothing could be paid for yet, so every booking is an unpaid hold: end them all.
UPDATE "seats"
SET "status" = 'AVAILABLE', "currentBookingId" = NULL, "holdExpiresAt" = NULL
WHERE "status" = 'HELD';

UPDATE "booking_seats"
SET "active" = false
FROM "bookings"
WHERE "bookings"."id" = "booking_seats"."bookingId"
  AND "bookings"."status" <> 'CONFIRMED'
  AND "booking_seats"."active";

UPDATE "bookings"
SET "status" = 'EXPIRED', "updatedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'PENDING';

-- The final protection against double booking
CREATE UNIQUE INDEX "booking_seats_one_active_per_seat"
ON "booking_seats"("seatId") WHERE "active";

-- One unpaid hold per person per event
CREATE UNIQUE INDEX "bookings_one_pending_per_user_event"
ON "bookings"("userId", "eventId") WHERE "status" = 'PENDING';

-- The columns that describe a seat's state must agree with each other
ALTER TABLE "seats" ADD CONSTRAINT "seats_state_check" CHECK (
  ("status" = 'AVAILABLE' AND "currentBookingId" IS NULL AND "holdExpiresAt" IS NULL)
  OR ("status" = 'HELD' AND "currentBookingId" IS NOT NULL AND "holdExpiresAt" IS NOT NULL)
  OR ("status" = 'SOLD' AND "currentBookingId" IS NOT NULL AND "holdExpiresAt" IS NULL)
);
