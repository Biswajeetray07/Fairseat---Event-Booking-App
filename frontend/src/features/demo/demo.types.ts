// The shapes the API sends. Dates arrive as ISO strings.

export type DemoPhase = "PREPARING" | "JOINING" | "SELLING" | "SOLD_OUT" | "STOPPED";

export interface DemoStats {
  phase: DemoPhase;
  joined: number;
  letIn: number;
  seatsSold: number;
  /** How often someone asked for a seat that another buyer already had. */
  seatTaken: number;
  seatsGivenBack: number;
  botRequests: number;
  botRefused: number;
  holdP95Ms: number | null;
  /** These two are only known once the run is over. */
  botPlaces: number | null;
  doubleBookings: number | null;
}

export interface DemoRun {
  eventId: string | null;
  startedAt: string;
  finishedAt: string | null;
  isRunning: boolean;
  stats: DemoStats;
}

export interface Demo {
  buyers: number;
  bots: number;
  seats: number;
  /** Null if a run can be started now. */
  nextStartAt: string | null;
  serverTime: string;
  run: DemoRun | null;
}
