import type { EntryRecord, ProgressRecord } from "./waiting-room.repository.js";
import { waitingRoomOpensAt } from "./waiting-room.schedule.js";

export type WaitingRoomStatusDTO =
  | "NOT_JOINED"
  | "WAITING"
  /** It is their turn. They have to come in before expiresAt. */
  | "INVITED"
  /** They can hold seats until expiresAt. */
  | "INSIDE"
  /** They did not come in on time, and can join again at the back. */
  | "MISSED_TURN"
  /** Their time to pick seats is over, and they can join again at the back. */
  | "TIME_OVER"
  | "LEFT";

/** Where one person stands in the waiting room of an event. */
export interface WaitingRoomDTO {
  /** From when people can join. */
  opensAt: Date;
  /** Everyone who has joined by then gets a random place. Later arrivals go behind them. */
  salesOpenAt: Date;
  status: WaitingRoomStatusDTO;
  joinedAt: Date | null;
  /** Null until sales open and the places are given out. */
  place: number | null;
  /** Can be a little too high, because people who gave up are still counted. */
  peopleAhead: number | null;
  /** Only set for INVITED and INSIDE. */
  expiresAt: Date | null;
  /** For the countdowns, because the clock of a device can be wrong. */
  serverTime: Date;
}

/** News for everyone in one waiting room. The same message goes to all of them. */
export interface WaitingRoomProgressDTO {
  /** The lowest place that is still waiting. Null if nobody with a place is waiting. */
  nextPlace: number | null;
  /** The highest place given out so far. Null until sales open. */
  lastPlace: number | null;
  /** ALL_HELD: nobody can pick a seat now, but unpaid ones can still come back. */
  seats: "FREE" | "ALL_HELD" | "SOLD_OUT";
}

function currentStatus({ status, isOver }: EntryRecord): WaitingRoomStatusDTO {
  if (!isOver) return status;
  return status === "INVITED" ? "MISSED_TURN" : "TIME_OVER";
}

export function toWaitingRoomDTO(salesOpenAt: Date, entry: EntryRecord | null): WaitingRoomDTO {
  const status = entry ? currentStatus(entry) : "NOT_JOINED";
  const place = status === "WAITING" ? (entry?.place ?? null) : null;

  return {
    opensAt: waitingRoomOpensAt(salesOpenAt),
    salesOpenAt,
    status,
    joinedAt: entry?.joinedAt ?? null,
    place,
    peopleAhead: place === null ? null : place - (entry?.firstPlace ?? place),
    expiresAt: status === "INVITED" || status === "INSIDE" ? (entry?.expiresAt ?? null) : null,
    serverTime: new Date(),
  };
}

export function toProgressDTO(progress: ProgressRecord): WaitingRoomProgressDTO {
  const { nextPlace, lastPlace, freeSeats, unsoldSeats } = progress;
  return {
    nextPlace,
    lastPlace,
    seats: freeSeats > 0 ? "FREE" : unsoldSeats > 0 ? "ALL_HELD" : "SOLD_OUT",
  };
}
