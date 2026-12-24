export type SeatStatus = "AVAILABLE" | "HELD" | "SOLD";

/** The part of a seat that changes during a sale. The API never says who holds a seat. */
export interface SeatChange {
  id: number;
  status: SeatStatus;
  /** When a held seat becomes available again. No message arrives at that moment. */
  holdExpiresAt: string | null;
  /** Goes up with every change, so a message that arrives late can be ignored. */
  version: number;
}

export interface Seat extends SeatChange {
  tierId: string;
  section: string;
  rowLabel: string;
  number: number;
}

/** The first message of the live stream: every seat, and the server's clock. */
export interface SeatSnapshot {
  serverTime: string;
  seats: Seat[];
}
