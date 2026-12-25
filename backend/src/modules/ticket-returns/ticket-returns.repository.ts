import type { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** The caller must already hold the lock on the ticket. */
export class TicketReturnsRepository {
  /** It may have been put on offer before the deadline, which can be over by now. */
  async hasListed(tx: Tx, ticketId: string): Promise<boolean> {
    return (await tx.ticketReturn.count({ where: { ticketId, status: "LISTED" } })) > 0;
  }

  async create(tx: Tx, ticketId: string, sellerId: string, now: Date): Promise<void> {
    await tx.ticketReturn.create({ data: { ticketId, sellerId, createdAt: now } });
  }

  /** Nobody else is asked. For a return that someone is deciding about right now. */
  async stopOffering(tx: Tx, ticketId: string, now: Date): Promise<void> {
    await tx.ticketReturn.updateMany({
      where: { ticketId, status: "LISTED", withdrawnAt: null },
      data: { withdrawnAt: now },
    });
  }

  /** For a seller who changed their mind again. */
  async keepOffering(tx: Tx, ticketId: string): Promise<void> {
    await tx.ticketReturn.updateMany({
      where: { ticketId, status: "LISTED" },
      data: { withdrawnAt: null },
    });
  }

  async cancelListed(tx: Tx, ticketId: string, now: Date): Promise<void> {
    await tx.ticketReturn.updateMany({
      where: { ticketId, status: "LISTED" },
      data: { status: "CANCELLED", closedAt: now },
    });
  }
}

export const ticketReturnsRepository = new TicketReturnsRepository();
