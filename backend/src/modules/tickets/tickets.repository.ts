import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const TICKET = {
  id: true,
  qrVersion: true,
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
          event: { select: { id: true, title: true, venue: true, city: true, startsAt: true } },
        },
      },
    },
  },
} satisfies Prisma.TicketSelect;

export type TicketRecord = Prisma.TicketGetPayload<{ select: typeof TICKET }>;

export class TicketsRepository {
  /** One ticket for every seat of a booking that was just paid for. */
  async createForBooking(
    tx: Prisma.TransactionClient,
    bookingId: string,
    ownerId: string,
  ): Promise<void> {
    const seats = await tx.bookingSeat.findMany({ where: { bookingId }, select: { id: true } });
    await tx.ticket.createMany({
      data: seats.map((seat) => ({ bookingSeatId: seat.id, ownerId })),
    });
  }

  /** Soonest event first, and seat by seat within an event. */
  async findByOwner(ownerId: string): Promise<TicketRecord[]> {
    return prisma.ticket.findMany({
      where: { ownerId },
      orderBy: [
        { bookingSeat: { booking: { event: { startsAt: "asc" } } } },
        { bookingSeat: { seatId: "asc" } },
      ],
      select: TICKET,
    });
  }

  /** Includes the owner in the query, so nobody can read another person's ticket. */
  async findOwned(id: string, ownerId: string): Promise<TicketRecord | null> {
    return prisma.ticket.findFirst({ where: { id, ownerId }, select: TICKET });
  }
}

export const ticketsRepository = new TicketsRepository();
