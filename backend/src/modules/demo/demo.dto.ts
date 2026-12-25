import type { DemoRun } from "../../generated/prisma/client.js";
import {
  COOLDOWN_SECONDS,
  DEMO_BOTS,
  DEMO_BUYERS,
  DEMO_SEATS,
  RUN_LIMIT_SECONDS,
} from "./demo.constants.js";

export type DemoPhase = "PREPARING" | "JOINING" | "SELLING" | "SOLD_OUT" | "STOPPED";

/** What has happened in a run so far. All of it is counted, nothing is estimated. */
export interface DemoStats {
  phase: DemoPhase;
  joined: number;
  letIn: number;
  seatsSold: number;
  /** How often someone asked for a seat that another buyer already had. */
  seatTaken: number;
  /** Seats that were held and then released. */
  seatsGivenBack: number;
  botRequests: number;
  /** Requests for a seat from bots that were not let in yet. */
  botRefused: number;
  /** 95% of the holds took at most this long, inside the server. */
  holdP95Ms: number | null;
  /** Read from the database at the end of the run. */
  botPlaces: number | null;
  doubleBookings: number | null;
}

export interface DemoRunDTO {
  /** For the live seat map. */
  eventId: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  isRunning: boolean;
  stats: DemoStats;
}

export interface DemoDTO {
  buyers: number;
  bots: number;
  seats: number;
  /** Null if a run can be started now. */
  nextStartAt: Date | null;
  serverTime: Date;
  /** The latest run, or null if there has never been one. */
  run: DemoRunDTO | null;
}

export function toDemoDTO(run: DemoRun | null, now = new Date()): DemoDTO {
  const nextStartAt = run && new Date(run.startedAt.getTime() + COOLDOWN_SECONDS * 1000);
  // A server that crashed in the middle of a run never said that it is over
  const endsBy = run ? run.startedAt.getTime() + (RUN_LIMIT_SECONDS + 15) * 1000 : 0;

  return {
    buyers: DEMO_BUYERS,
    bots: DEMO_BOTS,
    seats: DEMO_SEATS,
    nextStartAt: nextStartAt && nextStartAt > now ? nextStartAt : null,
    serverTime: now,
    run: run && {
      eventId: run.eventId,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      isRunning: run.finishedAt === null && now.getTime() < endsBy,
      stats: run.stats as unknown as DemoStats,
    },
  };
}
