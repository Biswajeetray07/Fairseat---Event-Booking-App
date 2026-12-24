import { ConflictError } from "../src/errors/app.error.js";
import type { Prisma } from "../src/generated/prisma/client.js";
import { HOLD_DURATION_MS } from "../src/modules/bookings/bookings.constants.js";
import {
  bookingsRepository,
  type BookingRecord,
} from "../src/modules/bookings/bookings.repository.js";
import { bookingsService } from "../src/modules/bookings/bookings.service.js";

// Another way to hold seats, only for comparing it with the row locks of the real code.
// It reads the seats without locking them, and saves only if their version is still the same.
// Unlike the real code it cannot take over seats whose hold ran out. The test has none.

type Tx = Prisma.TransactionClient;

interface HoldRequest {
  userId: string;
  eventId: string;
  seatIds: number[];
  ticketLimit: number;
}

/** The steps of the real service that this file calls or replaces. They are private there. */
interface HoldSteps {
  lockAndHold: (
    tx: Tx,
    request: HoldRequest,
  ) => Promise<{ booking: BookingRecord; changedSeatIds: number[] }>;
  assertWithinTicketLimit: (tx: Tx, request: HoldRequest) => Promise<void>;
  assertWithinHoldLimit: (tx: Tx, userId: string, eventId: string, now: Date) => Promise<void>;
}

const steps = bookingsService as unknown as HoldSteps;
const holdWithRowLocks = steps.lockAndHold;

let undoneBookings = 0;

function seatTaken(): ConflictError {
  return new ConflictError("At least one of these seats is already taken", { code: "SEAT_TAKEN" });
}

const holdOptimistically: HoldSteps["lockAndHold"] = async (tx, request) => {
  const { userId, eventId, seatIds } = request;

  // The same as in the real code, up to where that locks the seats
  const taken = await bookingsRepository.findSeatsHeldByOthers(tx, eventId, seatIds, userId);
  if (taken.length > 0) throw seatTaken();
  await bookingsRepository.lockBuyer(tx, userId, eventId);
  if (await bookingsRepository.findPending(tx, userId, eventId)) {
    throw new Error("The comparison only supports buyers without an earlier hold");
  }

  const seats = await tx.$queryRaw<
    { id: number; status: string; version: number; price: number }[]
  >`
    SELECT s.id, s.status, s.version, t.price
    FROM seats s
    JOIN price_tiers t ON t.id = s."tierId"
    WHERE s."eventId" = ${eventId} AND s.id = ANY(${seatIds}::int[])
    ORDER BY s.id
  `;
  const now = await bookingsRepository.readClock(tx);
  if (seats.some((seat) => seat.status !== "AVAILABLE")) throw seatTaken();
  await steps.assertWithinTicketLimit(tx, request);
  await steps.assertWithinHoldLimit(tx, userId, eventId, now);

  const expiresAt = new Date(now.getTime() + HOLD_DURATION_MS);
  const total = seats.reduce((sum, seat) => sum + seat.price, 0);
  const { id: bookingId } = await tx.booking.create({
    data: { userId, eventId, total, expiresAt, createdAt: now },
    select: { id: true },
  });

  // Only changes seats that nobody has changed since we read them
  const { count } = await tx.seat.updateMany({
    where: { OR: seats.map(({ id, version }) => ({ id, version })) },
    data: {
      status: "HELD",
      currentBookingId: bookingId,
      holdExpiresAt: expiresAt,
      version: { increment: 1 },
    },
  });
  if (count !== seats.length) {
    undoneBookings += 1;
    throw seatTaken();
  }

  await tx.bookingSeat.createMany({
    data: seats.map((seat) => ({ bookingId, seatId: seat.id, price: seat.price })),
  });
  return {
    booking: await bookingsRepository.findById(tx, bookingId),
    changedSeatIds: seatIds,
  };
};

export type LockingMethod = "row locks" | "optimistic";

/** Changes how the API in this process holds seats. */
export function useLockingMethod(method: LockingMethod): void {
  steps.lockAndHold = method === "optimistic" ? holdOptimistically : holdWithRowLocks;
  undoneBookings = 0;
}

/** Bookings that were created and then undone, because someone else was faster. */
export function countUndoneBookings(): number {
  return undoneBookings;
}
