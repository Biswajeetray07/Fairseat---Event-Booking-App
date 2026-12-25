import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const TRANSFER = {
  id: true,
  ticketId: true,
  expiresAt: true,
  cancelledAt: true,
  claimedAt: true,
  claimedById: true,
  ticket: {
    select: {
      bookingSeat: {
        select: {
          seat: {
            select: {
              section: true,
              rowLabel: true,
              number: true,
              tier: { select: { name: true } },
            },
          },
          booking: {
            select: {
              event: { select: { id: true, title: true, venue: true, city: true, startsAt: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.TicketTransferSelect;

export type TransferRecord = Prisma.TicketTransferGetPayload<{ select: typeof TRANSFER }>;

export interface LockedTicket {
  id: string;
  ownerId: string;
  qrVersion: number;
  startsAt: Date;
}

type Tx = Prisma.TransactionClient;

/** Everything that changes a ticket or its links has to lock the ticket first. */
export class TicketSharingRepository {
  /** Waits until nobody else is changing this ticket, then returns it as it is now. */
  async lockTicket(tx: Tx, ticketId: string): Promise<LockedTicket | null> {
    const [ticket] = await tx.$queryRaw<LockedTicket[]>`
      SELECT t.id, t."ownerId", t."qrVersion", e."startsAt"
      FROM tickets t
      JOIN booking_seats bs ON bs.id = t."bookingSeatId"
      JOIN bookings b ON b.id = bs."bookingId"
      JOIN events e ON e.id = b."eventId"
      WHERE t.id = ${ticketId}
      FOR UPDATE OF t
    `;
    return ticket ?? null;
  }

  async findByTokenHash(tokenHash: string, db: Tx = prisma): Promise<TransferRecord | null> {
    return db.ticketTransfer.findUnique({ where: { tokenHash }, select: TRANSFER });
  }

  async create(
    tx: Tx,
    transfer: { ticketId: string; tokenHash: string; createdAt: Date; expiresAt: Date },
  ): Promise<void> {
    await tx.ticketTransfer.create({ data: transfer });
  }

  /** Turns off the ticket's link, if it has one that nobody has claimed. */
  async cancelOpen(tx: Tx, ticketId: string, now: Date): Promise<void> {
    await tx.ticketTransfer.updateMany({
      where: { ticketId, claimedAt: null, cancelledAt: null },
      data: { cancelledAt: now },
    });
  }

  /** Gives the ticket to its new owner, with a new QR code. */
  async claim(
    tx: Tx,
    transferId: string,
    ticket: LockedTicket,
    userId: string,
    now: Date,
  ): Promise<void> {
    const qrVersion = ticket.qrVersion + 1;
    await tx.ticketTransfer.update({
      where: { id: transferId },
      data: { claimedAt: now, claimedById: userId },
    });
    await tx.ticket.update({ where: { id: ticket.id }, data: { ownerId: userId, qrVersion } });
    await tx.ticketHistoryEntry.create({
      data: { ticketId: ticket.id, change: "CLAIMED", userId, qrVersion, createdAt: now },
    });
  }
}

export const ticketSharingRepository = new TicketSharingRepository();
