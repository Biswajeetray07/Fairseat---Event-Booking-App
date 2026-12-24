import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

const SEAT = {
  id: true,
  tierId: true,
  section: true,
  rowLabel: true,
  number: true,
  status: true,
  holdExpiresAt: true,
  version: true,
} satisfies Prisma.SeatSelect;

export type SeatRecord = Prisma.SeatGetPayload<{ select: typeof SEAT }>;

export class SeatsRepository {
  /** Seats are created section by section and row by row, so ID order is also seat order. */
  async findByEvent(eventId: string): Promise<SeatRecord[]> {
    return prisma.seat.findMany({ where: { eventId }, orderBy: { id: "asc" }, select: SEAT });
  }

  async findStates(seatIds: number[]) {
    return prisma.seat.findMany({
      where: { id: { in: seatIds } },
      select: { id: true, status: true, holdExpiresAt: true, version: true },
    });
  }
}

export const seatsRepository = new SeatsRepository();
