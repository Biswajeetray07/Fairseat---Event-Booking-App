import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const BOOKING_DETAIL = {
  id: true,
  status: true,
  total: true,
  expiresAt: true,
  createdAt: true,
  event: { select: { id: true, title: true, venue: true, city: true, startsAt: true } },
  seats: {
    select: {
      price: true,
      seat: {
        select: {
          id: true,
          section: true,
          rowLabel: true,
          number: true,
          tier: { select: { name: true, currency: true } },
        },
      },
    },
    orderBy: { seatId: "asc" },
  },
} satisfies Prisma.BookingSelect;

const REQUESTED_SEAT = {
  id: true,
  status: true,
  holdExpiresAt: true,
  tier: { select: { price: true } },
} satisfies Prisma.SeatSelect;

export type BookingRecord = Prisma.BookingGetPayload<{ select: typeof BOOKING_DETAIL }>;
export type RequestedSeat = Prisma.SeatGetPayload<{ select: typeof REQUESTED_SEAT }>;

interface NewHold {
  userId: string;
  eventId: string;
  seats: RequestedSeat[];
  now: Date;
  expiresAt: Date;
}

/** During a rush, transactions wait longer than Prisma's default limits allow. */
const TRANSACTION_LIMITS = { maxWait: 10_000, timeout: 20_000 };

/** Ends the claims that earlier bookings still have on these seats after their holds ran out. */
async function releaseExpiredHolds(
  tx: Prisma.TransactionClient,
  seatIds: number[],
  now: Date,
): Promise<void> {
  const expired = { status: "PENDING", expiresAt: { lte: now } } satisfies Prisma.BookingWhereInput;

  await tx.booking.updateMany({
    where: { ...expired, seats: { some: { seatId: { in: seatIds }, active: true } } },
    data: { status: "EXPIRED" },
  });
  await tx.bookingSeat.updateMany({
    where: { seatId: { in: seatIds }, active: true, booking: { status: "EXPIRED" } },
    data: { active: false },
  });
}

export class BookingsRepository {
  /** Leaves out seats that do not exist or belong to another event. */
  async findRequestedSeats(eventId: string, seatIds: number[]): Promise<RequestedSeat[]> {
    return prisma.seat.findMany({
      where: { eventId, id: { in: seatIds } },
      orderBy: { id: "asc" },
      select: REQUESTED_SEAT,
    });
  }

  /**
   * Saves the booking and marks its seats as held, or does nothing at all.
   *
   * NAIVE: this trusts that the seats are still free, because the service checked a moment
   * ago. It locks nothing and does not check again.
   */
  async createHold({ userId, eventId, seats, now, expiresAt }: NewHold): Promise<BookingRecord> {
    const seatIds = seats.map((seat) => seat.id);

    return prisma.$transaction(async (tx) => {
      // The service only passes held seats if their hold has run out
      if (seats.some((seat) => seat.status === "HELD")) {
        await releaseExpiredHolds(tx, seatIds, now);
      }

      const booking = await tx.booking.create({
        data: {
          userId,
          eventId,
          expiresAt,
          total: seats.reduce((sum, seat) => sum + seat.tier.price, 0),
          seats: { create: seats.map((seat) => ({ seatId: seat.id, price: seat.tier.price })) },
        },
        select: BOOKING_DETAIL,
      });
      await tx.seat.updateMany({
        where: { id: { in: seatIds } },
        data: { status: "HELD", currentBookingId: booking.id, holdExpiresAt: expiresAt },
      });
      return booking;
    }, TRANSACTION_LIMITS);
  }

  /** Includes the owner in the query, so nobody can read another person's booking. */
  async findOwned(id: string, userId: string): Promise<BookingRecord | null> {
    return prisma.booking.findFirst({ where: { id, userId }, select: BOOKING_DETAIL });
  }

  async cancel(id: string): Promise<void> {
    await prisma.$transaction([
      // Someone else may have taken a seat after the hold ran out, so only free our own
      prisma.seat.updateMany({
        where: { currentBookingId: id },
        data: { status: "AVAILABLE", currentBookingId: null, holdExpiresAt: null },
      }),
      prisma.booking.update({ where: { id }, data: { status: "CANCELLED" } }),
      prisma.bookingSeat.updateMany({ where: { bookingId: id }, data: { active: false } }),
    ]);
  }
}

export const bookingsRepository = new BookingsRepository();
