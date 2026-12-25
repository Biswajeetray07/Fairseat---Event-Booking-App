import { Prisma, type BookingStatus, type SeatStatus } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const BOOKING_DETAIL = {
  id: true,
  status: true,
  total: true,
  expiresAt: true,
  createdAt: true,
  event: {
    select: { id: true, title: true, venue: true, city: true, startsAt: true, timeZone: true },
  },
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
      /** Set once the ticket was returned and someone else has bought it. */
      ticket: { select: { refund: { select: { status: true, amount: true } } } },
    },
    orderBy: { seatId: "asc" },
  },
  payment: {
    select: {
      status: true,
      checkoutUrl: true,
      refunds: {
        where: { ticketId: null },
        select: { status: true, amount: true, reason: true },
      },
    },
  },
  returnOffer: { select: { id: true } },
} satisfies Prisma.BookingSelect;

export type BookingRecord = Prisma.BookingGetPayload<{ select: typeof BOOKING_DETAIL }>;

export interface LockedSeat {
  id: number;
  status: SeatStatus;
  currentBookingId: string | null;
  holdExpiresAt: Date | null;
  price: number;
}

interface PendingBooking {
  id: string;
  seatIds: number[];
  expiresAt: Date;
  /** The seat still belongs to the seller, so this booking does not hold it. */
  isReturnedTicket: boolean;
}

interface NewHold {
  userId: string;
  eventId: string;
  seats: LockedSeat[];
  now: Date;
  expiresAt: Date;
}

interface NewReservation {
  userId: string;
  eventId: string;
  seatId: number;
  price: number;
  now: Date;
  expiresAt: Date;
}

type Tx = Prisma.TransactionClient;

/** During a rush, transactions wait longer than Prisma's default limits allow. */
const TRANSACTION_LIMITS = { maxWait: 10_000, timeout: 20_000 };

/** Every change to a seat must include this, so browsers can tell which message is newer. */
const NEXT_VERSION = { increment: 1 };

/** Nobody needs more of their history than this on one page. */
const MAX_LISTED_BOOKINGS = 50;

const FREE_SEAT = {
  status: "AVAILABLE",
  currentBookingId: null,
  holdExpiresAt: null,
  version: NEXT_VERSION,
} as const;

/**
 * Every transaction must take its locks in the same order: buyer, ticket, return offer, seats,
 * bookings, payments.
 * Two transactions that lock the same rows in a different order can block each other forever.
 */
export class BookingsRepository {
  /** Runs every step in one transaction. An error thrown by any step undoes all of them. */
  async transaction<T>(steps: (tx: Tx) => Promise<T>): Promise<T> {
    return prisma.$transaction(steps, TRANSACTION_LIMITS);
  }

  // ─── Locks ─────────────────────────────────────────────────────────────────
  // Each lock lasts until the transaction ends.

  /** Makes requests from one person for one event wait for each other. */
  async lockBuyer(tx: Tx, userId: string, eventId: string): Promise<void> {
    const key = `booking:${userId}:${eventId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }

  /**
   * Waits until nobody else is changing these seats, then returns them as they are now.
   * Leaves out seats that do not exist or belong to another event.
   */
  async lockSeats(tx: Tx, eventId: string, seatIds: number[]): Promise<LockedSeat[]> {
    return tx.$queryRaw<LockedSeat[]>`
      SELECT s.id, s.status, s."currentBookingId", s."holdExpiresAt", t.price
      FROM seats s
      JOIN price_tiers t ON t.id = s."tierId"
      WHERE s."eventId" = ${eventId} AND s.id = ANY(${seatIds}::int[])
      ORDER BY s.id
      FOR UPDATE OF s
    `;
  }

  async lockBookings(tx: Tx, ids: string[]): Promise<{ id: string; status: BookingStatus }[]> {
    return tx.$queryRaw<{ id: string; status: BookingStatus }[]>`
      SELECT id, status FROM bookings WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE
    `;
  }

  // ─── Reads ─────────────────────────────────────────────────────────────────

  /**
   * Which of these seats are taken, and by whom. A quick look without locks, so the answer can be
   * out of date a moment later.
   */
  async findSeatHolders(
    eventId: string,
    seatIds: number[],
    db: Tx = prisma,
  ): Promise<Map<number, string>> {
    const seats = await db.$queryRaw<{ id: number; userId: string }[]>`
      SELECT s.id, b."userId"
      FROM seats s
      JOIN bookings b ON b.id = s."currentBookingId"
      WHERE s."eventId" = ${eventId}
        AND s.id = ANY(${seatIds}::int[])
        AND (s.status = 'SOLD' OR s."holdExpiresAt" > clock_timestamp())
    `;
    return new Map(seats.map((seat) => [seat.id, seat.userId]));
  }

  /** The real time. now() would stay at the moment the transaction started, before any waiting. */
  async readClock(tx: Tx): Promise<Date> {
    const [{ time }] = await tx.$queryRaw<{ time: Date }[]>`SELECT clock_timestamp() AS "time"`;
    return time;
  }

  /** A person has at most one of these per event. Its hold may have run out. */
  async findPending(tx: Tx, userId: string, eventId: string): Promise<PendingBooking | null> {
    const booking = await tx.booking.findFirst({
      where: { userId, eventId, status: "PENDING" },
      select: {
        id: true,
        expiresAt: true,
        seats: { select: { seatId: true } },
        returnOffer: { select: { id: true } },
      },
    });
    if (!booking) return null;

    const { id, expiresAt, seats, returnOffer } = booking;
    return {
      id,
      expiresAt,
      seatIds: seats.map((seat) => seat.seatId),
      isReturnedTicket: returnOffer !== null,
    };
  }

  /** What this person bought, including tickets that they gave to a friend. */
  async countTickets(userId: string, eventId: string, db: Tx = prisma): Promise<number> {
    return db.bookingSeat.count({
      where: { active: true, booking: { userId, eventId, status: "CONFIRMED" } },
    });
  }

  /**
   * When each unpaid hold since then was made, newest first. Cancelled ones count too. Returned
   * tickets do not, because nobody can choose to be offered one.
   */
  async findUnpaidHoldTimes(tx: Tx, userId: string, eventId: string, since: Date): Promise<Date[]> {
    const bookings = await tx.booking.findMany({
      where: {
        userId,
        eventId,
        status: { not: "CONFIRMED" },
        createdAt: { gt: since },
        returnOffer: { is: null },
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    return bookings.map((booking) => booking.createdAt);
  }

  async findById(tx: Tx, id: string): Promise<BookingRecord> {
    return tx.booking.findUniqueOrThrow({ where: { id }, select: BOOKING_DETAIL });
  }

  /** Includes the owner in the query, so nobody can read another person's booking. */
  async findOwned(id: string, userId: string): Promise<BookingRecord | null> {
    return prisma.booking.findFirst({ where: { id, userId }, select: BOOKING_DETAIL });
  }

  async findByUser(userId: string, eventId?: string): Promise<BookingRecord[]> {
    return prisma.booking.findMany({
      where: { userId, eventId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_LISTED_BOOKINGS,
      select: BOOKING_DETAIL,
    });
  }

  // ─── Changes ───────────────────────────────────────────────────────────────
  // The caller must already hold the locks on these seats.

  /** Frees seats whose hold ran out, and ends the bookings that held them. */
  async releaseExpired(tx: Tx, seats: LockedSeat[]): Promise<void> {
    const seatIds = seats.map((seat) => seat.id);
    const bookingIds = [...new Set(seats.flatMap((seat) => seat.currentBookingId ?? []))];

    await this.lockBookings(tx, bookingIds);
    await tx.booking.updateMany({
      where: { id: { in: bookingIds }, status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    await tx.bookingSeat.updateMany({
      where: { seatId: { in: seatIds }, active: true },
      data: { active: false },
    });
    await tx.seat.updateMany({ where: { id: { in: seatIds } }, data: FREE_SEAT });
  }

  async createHold(
    tx: Tx,
    { userId, eventId, seats, now, expiresAt }: NewHold,
  ): Promise<BookingRecord> {
    const booking = await tx.booking.create({
      data: {
        userId,
        eventId,
        expiresAt,
        createdAt: now,
        total: seats.reduce((sum, seat) => sum + seat.price, 0),
        seats: { create: seats.map((seat) => ({ seatId: seat.id, price: seat.price })) },
      },
      select: BOOKING_DETAIL,
    });
    await tx.seat.updateMany({
      where: { id: { in: seats.map((seat) => seat.id) } },
      data: {
        status: "HELD",
        currentBookingId: booking.id,
        holdExpiresAt: expiresAt,
        version: NEXT_VERSION,
      },
    });
    return booking;
  }

  /** For a returned ticket. The seat stays with the seller until the buyer has paid. */
  async createForOffer(
    tx: Tx,
    { userId, eventId, seatId, price, now, expiresAt }: NewReservation,
  ): Promise<string> {
    const { id } = await tx.booking.create({
      data: {
        userId,
        eventId,
        expiresAt,
        createdAt: now,
        total: price,
        seats: { create: { seatId, price, active: false } },
      },
      select: { id: true },
    });
    return id;
  }

  /** Takes a sold seat from one booking and gives it to another. */
  async moveSeat(
    tx: Tx,
    from: { bookingSeatId: string; seatId: number },
    toBookingId: string,
  ): Promise<void> {
    // In this order, because the database never allows two active bookings for a seat
    await tx.bookingSeat.update({ where: { id: from.bookingSeatId }, data: { active: false } });
    await tx.bookingSeat.updateMany({
      where: { bookingId: toBookingId, seatId: from.seatId },
      data: { active: true },
    });
    await tx.seat.update({
      where: { id: from.seatId },
      data: { currentBookingId: toBookingId },
    });
  }

  /** For a booking that has no seats of its own any more. */
  async expire(tx: Tx, id: string): Promise<void> {
    await tx.booking.updateMany({ where: { id, status: "PENDING" }, data: { status: "EXPIRED" } });
  }

  /** Someone else may have taken a seat after the hold ran out, so this only frees our own. */
  async releaseSeats(tx: Tx, id: string): Promise<void> {
    await tx.seat.updateMany({ where: { currentBookingId: id }, data: FREE_SEAT });
    await tx.bookingSeat.updateMany({ where: { bookingId: id }, data: { active: false } });
  }

  async cancel(tx: Tx, id: string): Promise<void> {
    await this.releaseSeats(tx, id);
    await tx.booking.update({ where: { id }, data: { status: "CANCELLED" } });
  }

  async confirm(tx: Tx, id: string): Promise<void> {
    await tx.seat.updateMany({
      where: { currentBookingId: id },
      data: { status: "SOLD", holdExpiresAt: null, version: NEXT_VERSION },
    });
    await tx.booking.update({ where: { id }, data: { status: "CONFIRMED" } });
  }
}

export const bookingsRepository = new BookingsRepository();
