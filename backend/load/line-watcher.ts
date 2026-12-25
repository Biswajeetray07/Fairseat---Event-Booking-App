import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../src/lib/prisma.js";

// Looks at the database again and again while measure-waiting-room.ts runs, and writes down every
// moment in which a rule of the waiting room was broken.

const CHECK_INTERVAL_MS = 100;

export interface LineState {
  freeSeats: number;
  /** Let in, and not holding seats yet. */
  picking: number;
  /** Everyone who has been let in so far. */
  hadTurn: number;
  /** The highest place that was let in, and the lowest one that is still waiting. */
  lastIn: number | null;
  firstWaiting: number | null;
  token: number;
  leader: string;
}

/** One statement, so all the numbers are from the same moment. */
async function readLine(eventId: string): Promise<LineState | undefined> {
  const [state] = await prisma.$queryRaw<LineState[]>`
    SELECT
      (
        SELECT COUNT(*) FROM seats
        WHERE "eventId" = ${eventId}
          AND (status = 'AVAILABLE' OR (status = 'HELD' AND "holdExpiresAt" <= now()))
      )::int AS "freeSeats",
      (
        SELECT COUNT(*) FROM waiting_room_entries w
        WHERE w."eventId" = ${eventId}
          AND w.status IN ('INVITED', 'INSIDE') AND w."expiresAt" > now()
          AND NOT EXISTS (
            SELECT 1 FROM bookings b
            WHERE b."userId" = w."userId" AND b."eventId" = w."eventId"
              AND b.status = 'PENDING' AND b."expiresAt" > now()
          )
      )::int AS picking,
      (
        SELECT COUNT(*) FROM waiting_room_entries
        WHERE "eventId" = ${eventId} AND status <> 'WAITING'
      )::int AS "hadTurn",
      (
        SELECT MAX(place) FROM waiting_room_entries
        WHERE "eventId" = ${eventId} AND status <> 'WAITING'
      ) AS "lastIn",
      (
        SELECT MIN(place) FROM waiting_room_entries
        WHERE "eventId" = ${eventId} AND status = 'WAITING'
      ) AS "firstWaiting",
      token, holder AS leader
    FROM leases
    WHERE name = 'waiting-room'
  `;
  return state;
}

export class LineWatcher {
  readonly brokenRules: string[] = [];
  /** Which server led with which token. */
  readonly leaders = new Map<number, string>();
  checks = 0;
  mostPicking = 0;
  latest: LineState | undefined;

  private isRunning = true;
  private readonly finished: Promise<void>;

  constructor(private readonly eventId: string) {
    this.finished = this.run();
    // stop() passes it on. Without this, a failure would end the script before it cleans up.
    this.finished.catch(() => undefined);
  }

  /** Waits until the line looks like this. */
  async until(isReached: (state: LineState) => boolean, what: string): Promise<LineState> {
    const giveUpAt = Date.now() + 90_000;
    while (Date.now() < giveUpAt) {
      if (this.latest && isReached(this.latest)) return this.latest;
      await sleep(20);
    }
    throw new Error(`Waited 90 seconds in vain: ${what}`);
  }

  async stop(): Promise<void> {
    this.isRunning = false;
    await this.finished;
  }

  private async run(): Promise<void> {
    while (this.isRunning) {
      const state = await readLine(this.eventId);
      if (state) this.check(state);
      await sleep(CHECK_INTERVAL_MS);
    }
  }

  private check(state: LineState): void {
    this.checks += 1;
    this.mostPicking = Math.max(this.mostPicking, state.picking);
    if (state.picking > state.freeSeats) {
      this.brokenRules.push(`${state.picking} people picking, but ${state.freeSeats} free seats`);
    }
    if (state.lastIn !== null && state.firstWaiting !== null && state.lastIn > state.firstWaiting) {
      this.brokenRules.push(`Place ${state.lastIn} was let in before place ${state.firstWaiting}`);
    }
    if (this.latest && state.token < this.latest.token) {
      this.brokenRules.push(`The token went down from ${this.latest.token} to ${state.token}`);
    }
    const knownLeader = this.leaders.get(state.token);
    if (knownLeader && knownLeader !== state.leader) {
      this.brokenRules.push(`Two servers had the token ${state.token}`);
    }
    this.leaders.set(state.token, state.leader);
    this.latest = state;
  }
}
