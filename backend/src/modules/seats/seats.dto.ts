import type { SeatStatus } from "../../generated/prisma/client.js";
import { currentSeatStatus, type SeatState } from "./seats.availability.js";
import type { SeatRecord } from "./seats.repository.js";

/** The part of a seat that changes during a sale. Never says who holds it. */
export interface SeatChangeDTO {
  id: number;
  status: SeatStatus;
  /** When a held seat becomes available again. No message is sent at that moment. */
  holdExpiresAt: Date | null;
  /** Goes up with every change, so an older message can be ignored. */
  version: number;
}

/** The price is in the event's price tiers. */
export interface SeatDTO extends SeatChangeDTO {
  tierId: string;
  section: string;
  rowLabel: string;
  number: number;
}

export function toSeatChangeDTO(
  seat: SeatState & { id: number; version: number },
  now: Date,
): SeatChangeDTO {
  const status = currentSeatStatus(seat, now);
  return {
    id: seat.id,
    status,
    holdExpiresAt: status === "HELD" ? seat.holdExpiresAt : null,
    version: seat.version,
  };
}

export function toSeatDTO(seat: SeatRecord, now: Date): SeatDTO {
  return {
    ...toSeatChangeDTO(seat, now),
    tierId: seat.tierId,
    section: seat.section,
    rowLabel: seat.rowLabel,
    number: seat.number,
  };
}
