import type { Prisma } from "../../generated/prisma/client.js";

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
}

export const ticketsRepository = new TicketsRepository();
