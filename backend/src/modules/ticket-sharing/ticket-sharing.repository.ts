import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import type { LockedTicket } from "../tickets/tickets.repository.js";

const TRANSFER = {
  id: true,
  ticketId: true,
  expiresAt: true,
  cancelledAt: true,
  claimedAt: true,
  claimedById: true,
  ticket: {
    select: {
      checkedInAt: true,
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
    },
  },
} satisfies Prisma.TicketTransferSelect;

export type TransferRecord = Prisma.TicketTransferGetPayload<{ select: typeof TRANSFER }>;

type Tx = Prisma.TransactionClient;

/** For every change, the caller must already hold the lock on the ticket. */
export class TicketSharingRepository {
  async findByTokenHash(tokenHash: string, db: Tx = prisma): Promise<TransferRecord | null> {
    return db.ticketTransfer.findUnique({ where: { tokenHash }, select: TRANSFER });
  }

  /** Whether someone could claim the ticket right now. */
  async hasWorkingLink(tx: Tx, ticketId: string, now: Date): Promise<boolean> {
    const count = await tx.ticketTransfer.count({
      where: { ticketId, claimedAt: null, cancelledAt: null, expiresAt: { gt: now } },
    });
    return count > 0;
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
