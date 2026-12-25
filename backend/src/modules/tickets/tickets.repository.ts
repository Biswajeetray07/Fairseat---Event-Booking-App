import { NotFoundError } from "../../errors/app.error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const TICKET = {
  id: true,
  qrVersion: true,
  checkedInAt: true,
  /** The link to share it, if there is one. It may have run out. */
  transfers: {
    where: { claimedAt: null, cancelledAt: null },
    select: { expiresAt: true },
  },
  /** Set if the owner wants to return it. That stops counting a day before the event. */
  returns: {
    where: { status: "LISTED" },
    select: {
      id: true,
      withdrawnAt: true,
      /** Someone from the waitlist is deciding, unless the time has run out. */
      offers: { where: { status: "OFFERED" }, select: { expiresAt: true } },
    },
  },
  bookingSeat: {
    select: {
      price: true,
      seat: {
        select: {
          section: true,
          rowLabel: true,
          number: true,
          tier: { select: { name: true, currency: true } },
        },
      },
      booking: {
        select: {
          userId: true,
          event: {
            select: {
              id: true,
              title: true,
              venue: true,
              city: true,
              startsAt: true,
              timeZone: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.TicketSelect;

export type TicketRecord = Prisma.TicketGetPayload<{ select: typeof TICKET }>;

export interface LockedTicket {
  id: string;
  ownerId: string;
  /** Who paid for it. Someone else can own it by now. */
  buyerId: string;
  qrVersion: number;
  startsAt: Date;
  /** Set once someone has come in with it. */
  checkedInAt: Date | null;
  checkInId: string | null;
}

interface SoldTicket {
  bookingSeatId: string;
  seatId: number;
  price: number;
  /** The payment that the seller's money is in. */
  paymentId: string | null;
}

export class TicketsRepository {
  // ─── Locks ─────────────────────────────────────────────────────────────────
  // Everything that changes a ticket, its link or its return has to lock the ticket first.

  /**
   * Waits until nobody else is changing this ticket, then returns it as it is now. Null if it
   * was returned, because nothing can happen to it after that.
   */
  async lock(tx: Prisma.TransactionClient, id: string): Promise<LockedTicket | null> {
    const [ticket] = await tx.$queryRaw<LockedTicket[]>`
      SELECT t.id, t."ownerId", b."userId" AS "buyerId", t."qrVersion", e."startsAt",
             t."checkedInAt", t."checkInId"
      FROM tickets t
      JOIN booking_seats bs ON bs.id = t."bookingSeatId"
      JOIN bookings b ON b.id = bs."bookingId"
      JOIN events e ON e.id = b."eventId"
      WHERE t.id = ${id} AND t.status = 'VALID'
      FOR UPDATE OF t
    `;
    return ticket ?? null;
  }

  /** Other people's tickets are answered like tickets that do not exist. */
  async lockOwned(
    tx: Prisma.TransactionClient,
    id: string,
    ownerId: string,
  ): Promise<LockedTicket> {
    const ticket = await this.lock(tx, id);
    if (ticket?.ownerId !== ownerId) throw new NotFoundError("Ticket not found");
    return ticket;
  }

  // ─── Reads and changes ─────────────────────────────────────────────────────

  /** One ticket for every seat of a booking that was just paid for. */
  async createForBooking(
    tx: Prisma.TransactionClient,
    bookingId: string,
    ownerId: string,
  ): Promise<void> {
    const seats = await tx.bookingSeat.findMany({ where: { bookingId }, select: { id: true } });
    const tickets = await tx.ticket.createManyAndReturn({
      data: seats.map((seat) => ({ bookingSeatId: seat.id, ownerId })),
      select: { id: true, qrVersion: true },
    });
    await tx.ticketHistoryEntry.createMany({
      data: tickets.map(({ id, qrVersion }) => ({
        ticketId: id,
        change: "ISSUED" as const,
        userId: ownerId,
        qrVersion,
      })),
    });
  }

  /** Ends a ticket that someone else has bought. Returns what is needed to move the seat. */
  async markReturned(
    tx: Prisma.TransactionClient,
    ticketId: string,
    now: Date,
  ): Promise<SoldTicket> {
    const { ownerId, qrVersion, bookingSeat } = await tx.ticket.update({
      where: { id: ticketId },
      data: { status: "RETURNED" },
      select: {
        ownerId: true,
        qrVersion: true,
        bookingSeat: {
          select: {
            id: true,
            seatId: true,
            price: true,
            booking: { select: { payment: { select: { id: true } } } },
          },
        },
      },
    });
    await tx.ticketHistoryEntry.create({
      data: { ticketId, change: "RETURNED", userId: ownerId, qrVersion, createdAt: now },
    });
    return {
      bookingSeatId: bookingSeat.id,
      seatId: bookingSeat.seatId,
      price: bookingSeat.price,
      paymentId: bookingSeat.booking.payment?.id ?? null,
    };
  }

  /** The caller must hold the lock on the ticket, and have checked that it was not used. */
  async markCheckedIn(
    tx: Prisma.TransactionClient,
    { id, ownerId, qrVersion }: LockedTicket,
    checkInId: string,
    now: Date,
  ): Promise<void> {
    await tx.ticket.update({ where: { id }, data: { checkedInAt: now, checkInId } });
    await tx.ticketHistoryEntry.create({
      data: { ticketId: id, change: "CHECKED_IN", userId: ownerId, qrVersion, createdAt: now },
    });
  }

  /** The caller must hold the lock on the ticket. */
  async undoCheckIn(
    tx: Prisma.TransactionClient,
    { id, ownerId, qrVersion }: LockedTicket,
    now: Date,
  ): Promise<void> {
    await tx.ticket.update({ where: { id }, data: { checkedInAt: null, checkInId: null } });
    await tx.ticketHistoryEntry.create({
      data: { ticketId: id, change: "CHECK_IN_UNDONE", userId: ownerId, qrVersion, createdAt: now },
    });
  }

  /** Soonest event first, and seat by seat within an event. */
  async findByOwner(ownerId: string, eventId?: string): Promise<TicketRecord[]> {
    return prisma.ticket.findMany({
      where: { ownerId, status: "VALID", bookingSeat: { booking: { eventId } } },
      orderBy: [
        { bookingSeat: { booking: { event: { startsAt: "asc" } } } },
        { bookingSeat: { seatId: "asc" } },
      ],
      select: TICKET,
    });
  }

  /** Includes the owner in the query, so nobody can read another person's ticket. */
  async findOwned(id: string, ownerId: string): Promise<TicketRecord | null> {
    return prisma.ticket.findFirst({ where: { id, ownerId, status: "VALID" }, select: TICKET });
  }
}

export const ticketsRepository = new TicketsRepository();
