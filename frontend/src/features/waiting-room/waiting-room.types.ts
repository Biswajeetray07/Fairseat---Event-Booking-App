// The shapes the API sends. Dates arrive as ISO strings.

export type WaitingRoomStatus =
  | "NOT_JOINED"
  | "WAITING"
  /** It is their turn. They have to come in before expiresAt. */
  | "INVITED"
  /** They can hold seats until expiresAt. */
  | "INSIDE"
  | "MISSED_TURN"
  | "TIME_OVER"
  | "LEFT";

/** Where the signed-in user stands in the waiting room of an event. */
export interface WaitingRoom {
  opensAt: string;
  salesOpenAt: string;
  status: WaitingRoomStatus;
  joinedAt: string | null;
  /** Null until ticket sales open and the places are given out. */
  place: number | null;
  peopleAhead: number | null;
  /** Only set for INVITED and INSIDE. */
  expiresAt: string | null;
  serverTime: string;
}

/** How the line moves. The live stream sends the same message to everyone. */
export interface WaitingRoomProgress {
  /** The lowest place that is still waiting. */
  nextPlace: number | null;
  /** The highest place given out so far. Null until ticket sales open. */
  lastPlace: number | null;
  /** ALL_HELD means that unpaid seats can still come back. */
  seats: "FREE" | "ALL_HELD" | "SOLD_OUT";
}
