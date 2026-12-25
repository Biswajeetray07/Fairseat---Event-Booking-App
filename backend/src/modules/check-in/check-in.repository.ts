import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const SCANNED_TICKET = {
  id: true,
  ownerId: true,
  qrVersion: true,
  checkedInAt: true,
  bookingSeat: {
    select: {
      booking: { select: { eventId: true } },
      seat: {
        select: { section: true, rowLabel: true, number: true, tier: { select: { name: true } } },
      },
    },
  },
} satisfies Prisma.TicketSelect;

/** Everything that decides whether it lets someone in is read again under a lock. */
export type ScannedTicketRecord = Prisma.TicketGetPayload<{ select: typeof SCANNED_TICKET }>;

export class CheckInRepository {
  /** Null if it is not a published event of this organizer. */
  async findOwnEvent(id: string, organizerId: string): Promise<{ startsAt: Date } | null> {
    return prisma.event.findFirst({
      where: { id, organizerId, status: "PUBLISHED" },
      select: { startsAt: true },
    });
  }

  async findTicket(id: string): Promise<ScannedTicketRecord | null> {
    return prisma.ticket.findUnique({ where: { id }, select: SCANNED_TICKET });
  }

  /** For a code that was typed. It is nearly always one ticket, but two can start the same. */
  async findTicketsByPrefix(eventId: string, idPrefix: string): Promise<ScannedTicketRecord[]> {
    return prisma.ticket.findMany({
      where: { id: { startsWith: idPrefix }, bookingSeat: { booking: { eventId } } },
      select: SCANNED_TICKET,
    });
  }

  /** The tickets that this scan let people in with. Usually one, or all of a group. */
  async findCheckedIn(eventId: string, checkInId: string): Promise<ScannedTicketRecord[]> {
    return prisma.ticket.findMany({
      where: { checkInId, bookingSeat: { booking: { eventId } } },
      orderBy: { bookingSeat: { seatId: "asc" } },
      select: SCANNED_TICKET,
    });
  }

  /**
   * Tickets that one person has for the event and nobody has used. Leaves out those with a working
   * link, because a friend is supposed to come with them.
   */
  async findUnused(eventId: string, ownerId: string): Promise<ScannedTicketRecord[]> {
    return prisma.ticket.findMany({
      where: {
        ownerId,
        status: "VALID",
        checkedInAt: null,
        bookingSeat: { booking: { eventId } },
        transfers: {
          none: { claimedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } },
        },
      },
      orderBy: { bookingSeat: { seatId: "asc" } },
      select: SCANNED_TICKET,
    });
  }

  async countTickets(eventId: string): Promise<{ ticketCount: number; checkedInCount: number }> {
    const { _count } = await prisma.ticket.aggregate({
      where: { status: "VALID", bookingSeat: { booking: { eventId } } },
      _count: { _all: true, checkedInAt: true },
    });
    return { ticketCount: _count._all, checkedInCount: _count.checkedInAt };
  }
}

export const checkInRepository = new CheckInRepository();
