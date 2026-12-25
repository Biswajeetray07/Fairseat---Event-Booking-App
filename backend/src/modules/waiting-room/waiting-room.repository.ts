import { Prisma, type WaitingRoomStatus } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { ENTER_SECONDS, LEADER_JOB, MAX_PICKING, PICK_SECONDS } from "./waiting-room.constants.js";

type Tx = Prisma.TransactionClient;

export interface EntryRecord {
  status: WaitingRoomStatus;
  joinedAt: Date;
  place: number | null;
  expiresAt: Date | null;
  /** The time to come in or to pick seats has run out. */
  isOver: boolean;
  /** The lowest place that is still waiting. */
  firstPlace: number | null;
}

export interface ProgressRecord {
  nextPlace: number | null;
  lastPlace: number | null;
  freeSeats: number;
  unsoldSeats: number;
}

/**
 * Finds a row only if no other server has become the leader since we got this token. It also
 * locks that row, so nobody can take over until the statement around it is done.
 */
const ifStillLeader = (token: number) => Prisma.sql`
  SELECT 1 FROM leases WHERE name = ${LEADER_JOB} AND token = ${token}::int FOR SHARE
`;

/** The database sets every time in here, because the clocks of several API servers can differ. */
export class WaitingRoomRepository {
  // ─── For the person waiting ────────────────────────────────────────────────

  /** One entry per person. It only starts again at the back once an earlier turn is over. */
  async join(eventId: string, userId: string): Promise<void> {
    await prisma.$executeRaw`
      INSERT INTO waiting_room_entries AS entry ("eventId", "userId")
      VALUES (${eventId}, ${userId})
      ON CONFLICT ("eventId", "userId") DO UPDATE
      SET status = 'WAITING', "joinedAt" = clock_timestamp(), place = NULL, "expiresAt" = NULL
      WHERE entry.status = 'LEFT' OR entry."expiresAt" <= clock_timestamp()
    `;
  }

  /** Null if this person never joined. */
  async findOwn(eventId: string, userId: string): Promise<EntryRecord | null> {
    const [entry] = await prisma.$queryRaw<EntryRecord[]>`
      SELECT e.status, e."joinedAt", e.place, e."expiresAt",
        COALESCE(e."expiresAt" <= clock_timestamp(), false) AS "isOver",
        (
          SELECT MIN(w.place) FROM waiting_room_entries w
          WHERE w."eventId" = e."eventId" AND w.status = 'WAITING'
        ) AS "firstPlace"
      FROM waiting_room_entries e
      WHERE e."eventId" = ${eventId} AND e."userId" = ${userId}
    `;
    return entry ?? null;
  }

  /** Returns false if it is not their turn. */
  async enter(eventId: string, userId: string): Promise<boolean> {
    const count = await prisma.$executeRaw`
      UPDATE waiting_room_entries
      SET status = 'INSIDE',
          "expiresAt" = clock_timestamp() + ${PICK_SECONDS}::int * interval '1 second'
      WHERE "eventId" = ${eventId} AND "userId" = ${userId}
        AND status = 'INVITED' AND "expiresAt" > clock_timestamp()
    `;
    return count === 1;
  }

  async isInside(eventId: string, userId: string): Promise<boolean> {
    const rows = await prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM waiting_room_entries
      WHERE "eventId" = ${eventId} AND "userId" = ${userId}
        AND status = 'INSIDE' AND "expiresAt" > clock_timestamp()
    `;
    return rows.length === 1;
  }

  async leave(eventId: string, userId: string): Promise<void> {
    await prisma.waitingRoomEntry.updateMany({
      where: { eventId, userId },
      data: { status: "LEFT", expiresAt: null },
    });
  }

  /** For someone who has paid. If they are in line for more tickets by now, they stay there. */
  async leaveAfterPaying(tx: Tx, eventId: string, userId: string): Promise<void> {
    await tx.waitingRoomEntry.updateMany({
      where: { eventId, userId, status: "INSIDE" },
      data: { status: "LEFT", expiresAt: null },
    });
  }

  // ─── For everyone waiting ──────────────────────────────────────────────────

  async findProgress(eventId: string): Promise<ProgressRecord> {
    const [progress] = await prisma.$queryRaw<ProgressRecord[]>`
      SELECT
        (
          SELECT MIN(place) FROM waiting_room_entries
          WHERE "eventId" = ${eventId} AND status = 'WAITING'
        ) AS "nextPlace",
        (SELECT MAX(place) FROM waiting_room_entries WHERE "eventId" = ${eventId}) AS "lastPlace",
        COUNT(*) FILTER (
          WHERE status = 'AVAILABLE'
            OR (status = 'HELD' AND "holdExpiresAt" <= clock_timestamp())
        )::int AS "freeSeats",
        COUNT(*) FILTER (WHERE status <> 'SOLD')::int AS "unsoldSeats"
      FROM seats
      WHERE "eventId" = ${eventId}
    `;
    return progress;
  }

  // ─── For the leading server ────────────────────────────────────────────────
  // Each of these is a single statement that checks the leader's token itself. A server that
  // freezes can therefore never stop in the middle and keep the others waiting.

  /** Events on sale where someone is waiting and a seat could still become free. */
  async findOpenRooms(): Promise<string[]> {
    const events = await prisma.$queryRaw<{ id: string }[]>`
      SELECT e.id
      FROM events e
      WHERE e."waitingRoom" AND e.status = 'PUBLISHED' AND NOT e."salesPaused"
        AND e."salesOpenAt" <= now() AND e."startsAt" > now()
        AND EXISTS (
          SELECT 1 FROM waiting_room_entries w WHERE w."eventId" = e.id AND w.status = 'WAITING'
        )
        AND EXISTS (SELECT 1 FROM seats s WHERE s."eventId" = e.id AND s.status <> 'SOLD')
    `;
    return events.map((event) => event.id);
  }

  /**
   * Gives a place to everyone who has none. Whoever joined before the sale gets a random one, and
   * later arrivals go behind them, first come first served. PostgreSQL's random() can be guessed,
   * and random UUIDs cannot.
   */
  async givePlaces(eventId: string, token: number): Promise<void> {
    await prisma.$executeRaw`
      WITH leader AS MATERIALIZED (${ifStillLeader(token)}),
      last AS (
        SELECT COALESCE(MAX(place), 0) AS place
        FROM waiting_room_entries WHERE "eventId" = ${eventId}
      ),
      arrivals AS (
        SELECT w.id, ROW_NUMBER() OVER (
          ORDER BY
            w."joinedAt" >= e."salesOpenAt",
            CASE WHEN w."joinedAt" < e."salesOpenAt" THEN gen_random_uuid() END,
            w."joinedAt",
            w.id
        ) AS number
        FROM waiting_room_entries w
        JOIN events e ON e.id = w."eventId"
        WHERE w."eventId" = ${eventId} AND w.status = 'WAITING' AND w.place IS NULL
      )
      UPDATE waiting_room_entries w
      SET place = last.place + arrivals.number
      FROM arrivals, last, leader
      WHERE w.id = arrivals.id AND w.status = 'WAITING'
    `;
  }

  /**
   * Lets the next people in. Never more than there are free seats, minus the people who are
   * already looking for one. Whoever holds seats has found theirs, so they make room for others.
   * Returns how many were invited, or null if another server leads now.
   */
  async inviteNext(eventId: string, token: number): Promise<number | null> {
    const [{ isLeader, invited }] = await prisma.$queryRaw<
      { isLeader: boolean; invited: number }[]
    >`
      WITH leader AS MATERIALIZED (${ifStillLeader(token)}),
      free AS (
        SELECT COUNT(*) AS seats
        FROM seats
        WHERE "eventId" = ${eventId}
          AND (status = 'AVAILABLE' OR (status = 'HELD' AND "holdExpiresAt" <= clock_timestamp()))
      ),
      picking AS (
        SELECT COUNT(*) AS people
        FROM waiting_room_entries w
        WHERE w."eventId" = ${eventId}
          AND w.status IN ('INVITED', 'INSIDE') AND w."expiresAt" > clock_timestamp()
          AND NOT EXISTS (
            SELECT 1 FROM bookings b
            WHERE b."userId" = w."userId" AND b."eventId" = w."eventId"
              AND b.status = 'PENDING' AND b."expiresAt" > clock_timestamp()
          )
      ),
      next AS (
        SELECT id
        FROM waiting_room_entries
        WHERE "eventId" = ${eventId} AND status = 'WAITING' AND place IS NOT NULL
        ORDER BY place
        LIMIT (
          SELECT GREATEST(LEAST(${MAX_PICKING}::int, free.seats) - picking.people, 0)
          FROM free, picking
        )
      ),
      invited AS (
        UPDATE waiting_room_entries w
        SET status = 'INVITED',
            "expiresAt" = clock_timestamp() + ${ENTER_SECONDS}::int * interval '1 second'
        FROM next, leader
        WHERE w.id = next.id AND w.status = 'WAITING'
        RETURNING w.id
      )
      SELECT EXISTS (SELECT 1 FROM leader) AS "isLeader",
             (SELECT COUNT(*) FROM invited)::int AS invited
    `;
    return isLeader ? invited : null;
  }
}

export const waitingRoomRepository = new WaitingRoomRepository();
