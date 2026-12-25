import type { DemoRun, Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { COOLDOWN_SECONDS, LOST_RUN_SECONDS } from "./demo.constants.js";
import type { DemoStats } from "./demo.dto.js";

/** ".invalid" can never be a real address, so nobody can sign up with one of these. */
const EMAIL_DOMAIN = "@demo.fairseat.invalid";
const NO_PASSWORD = "cannot-sign-in";

const toJson = (stats: DemoStats) => ({ ...stats }) satisfies Prisma.InputJsonObject;

export class DemoRepository {
  // ─── The run ───────────────────────────────────────────────────────────────

  async findRun(): Promise<DemoRun | null> {
    return prisma.demoRun.findUnique({ where: { id: 1 } });
  }

  /**
   * Starts a run if the last one has been over for long enough. It is a single statement on a single
   * row, so many visitors who press the button at once, on any server, start only one.
   */
  async claimRun(runId: string, stats: DemoStats): Promise<boolean> {
    const count = await prisma.$executeRaw`
      INSERT INTO demo_runs AS run (id, "runId", "startedAt", stats)
      VALUES (1, ${runId}, clock_timestamp(), ${JSON.stringify(stats)}::jsonb)
      ON CONFLICT (id) DO UPDATE
      SET "runId" = EXCLUDED."runId", "eventId" = NULL, "startedAt" = EXCLUDED."startedAt",
          "finishedAt" = NULL, stats = EXCLUDED.stats
      WHERE run."finishedAt" <= clock_timestamp() - ${COOLDOWN_SECONDS}::int * interval '1 second'
         OR run."startedAt" <= clock_timestamp() - ${LOST_RUN_SECONDS}::int * interval '1 second'
    `;
    return count === 1;
  }

  async saveRun(
    runId: string,
    stats: DemoStats,
    changes: { eventId?: string; finishedAt?: Date } = {},
  ): Promise<void> {
    await prisma.demoRun.updateMany({
      where: { runId },
      data: { ...changes, stats: toJson(stats) },
    });
  }

  // ─── Preparing it ──────────────────────────────────────────────────────────

  /** Also deletes the seats, bookings, payments and tickets of the last run. */
  async deleteEvents(): Promise<void> {
    await prisma.event.deleteMany({ where: { isDemo: true } });
  }

  async findOrCreateOrganizer(): Promise<string> {
    const email = `organizer${EMAIL_DOMAIN}`;
    const { id } = await prisma.user.upsert({
      where: { email },
      create: { email, passwordHash: NO_PASSWORD, name: "Rush demo", role: "ORGANIZER" },
      update: {},
      select: { id: true },
    });
    return id;
  }

  /** The simulated people are the same in every run. */
  async findOrCreatePeople(count: number): Promise<string[]> {
    const emails = Array.from({ length: count }, (_, index) => `person-${index}${EMAIL_DOMAIN}`);
    await prisma.user.createMany({
      data: emails.map((email) => ({ email, passwordHash: NO_PASSWORD })),
      skipDuplicates: true,
    });
    const people = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    return people.map((person) => person.id);
  }

  /** Call this before the event is published, so it is never listed. */
  async markAsDemo(eventId: string): Promise<void> {
    await prisma.event.update({
      where: { id: eventId },
      data: { isDemo: true, waitingRoom: true },
    });
  }

  // ─── While it runs ─────────────────────────────────────────────────────────

  /** Everyone who has joined until now takes part in the draw. */
  async openSales(eventId: string): Promise<Date> {
    const [{ salesOpenAt }] = await prisma.$queryRaw<{ salesOpenAt: Date }[]>`
      UPDATE events SET "salesOpenAt" = clock_timestamp() WHERE id = ${eventId}
      RETURNING "salesOpenAt"
    `;
    return salesOpenAt;
  }

  async findInvited(eventId: string): Promise<string[]> {
    const entries = await prisma.waitingRoomEntry.findMany({
      where: { eventId, status: "INVITED" },
      orderBy: { place: "asc" },
      select: { userId: true },
    });
    return entries.map((entry) => entry.userId);
  }

  async findFreeSeats(eventId: string): Promise<number[]> {
    const seats = await prisma.seat.findMany({
      where: { eventId, status: "AVAILABLE" },
      orderBy: { id: "asc" },
      select: { id: true },
    });
    return seats.map((seat) => seat.id);
  }

  /** The other parts of the app leave payments with an unknown provider alone. */
  async createPayment(bookingId: string, amount: number, currency: string): Promise<string> {
    const { id } = await prisma.payment.create({
      data: { bookingId, amount, currency, provider: "demo", nextCheckAt: new Date() },
      select: { id: true },
    });
    return id;
  }

  // ─── After it ──────────────────────────────────────────────────────────────

  /**
   * Counts what was really saved: seats that several people have a ticket for, and places of bots.
   * It counts tickets and not active bookings, because a unique index refuses a second active
   * booking. That count could never be anything but 0, so it would prove nothing.
   */
  async checkResult(
    eventId: string,
    botIds: string[],
  ): Promise<{ doubleBookings: number; botPlaces: number }> {
    const [{ doubleBookings }] = await prisma.$queryRaw<{ doubleBookings: number }[]>`
      SELECT COUNT(*)::int AS "doubleBookings"
      FROM (
        SELECT bs."seatId"
        FROM tickets t
        JOIN booking_seats bs ON bs.id = t."bookingSeatId"
        JOIN seats s ON s.id = bs."seatId"
        WHERE s."eventId" = ${eventId} AND t.status = 'VALID'
        GROUP BY bs."seatId"
        HAVING COUNT(*) > 1
      ) AS seats_sold_twice
    `;
    const botPlaces = await prisma.waitingRoomEntry.count({
      where: { eventId, userId: { in: botIds } },
    });
    return { doubleBookings, botPlaces };
  }
}

export const demoRepository = new DemoRepository();
