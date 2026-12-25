import type { Prisma, WaitlistStatus } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

export interface WaitlistEntryRecord {
  status: WaitlistStatus;
  peopleAhead: number;
}

export class WaitlistRepository {
  /** One entry per person. Someone who was on the list before starts again at the back. */
  async join(eventId: string, userId: string): Promise<void> {
    await prisma.$executeRaw`
      INSERT INTO waitlist_entries AS entry ("eventId", "userId")
      VALUES (${eventId}, ${userId})
      ON CONFLICT ("eventId", "userId") DO UPDATE
      SET status = 'WAITING', "joinedAt" = clock_timestamp()
      WHERE entry.status <> 'WAITING'
    `;
  }

  async leave(tx: Prisma.TransactionClient, eventId: string, userId: string): Promise<void> {
    await tx.waitlistEntry.updateMany({
      where: { eventId, userId },
      data: { status: "LEFT" },
    });
  }

  /** Null if this person never joined. */
  async findOwn(eventId: string, userId: string): Promise<WaitlistEntryRecord | null> {
    const [entry] = await prisma.$queryRaw<WaitlistEntryRecord[]>`
      SELECT e.status,
        (
          SELECT COUNT(*) FROM waitlist_entries w
          WHERE w."eventId" = e."eventId" AND w.status = 'WAITING'
            AND (w."joinedAt", w.id) < (e."joinedAt", e.id)
        )::int AS "peopleAhead"
      FROM waitlist_entries e
      WHERE e."eventId" = ${eventId} AND e."userId" = ${userId}
    `;
    return entry ?? null;
  }

  /** Leaves out this person, because nobody can buy their own ticket. */
  async countOthersWaiting(eventId: string, userId: string): Promise<number> {
    return prisma.waitlistEntry.count({
      where: { eventId, status: "WAITING", userId: { not: userId } },
    });
  }

  /** A seat whose hold ran out is free, even though its row still says HELD. */
  async hasFreeSeats(eventId: string): Promise<boolean> {
    const [{ hasFree }] = await prisma.$queryRaw<{ hasFree: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM seats
        WHERE "eventId" = ${eventId}
          AND (
            status = 'AVAILABLE'
            OR (status = 'HELD' AND "holdExpiresAt" <= clock_timestamp())
          )
      ) AS "hasFree"
    `;
    return hasFree;
  }
}

export const waitlistRepository = new WaitlistRepository();
