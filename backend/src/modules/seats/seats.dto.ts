import type { SeatStatus } from "../../generated/prisma/client.js";
import { currentSeatStatus } from "./seats.availability.js";
import type { SeatRecord } from "./seats.repository.js";

/** Never says who holds a seat. The price is in the event's price tiers. */
export interface SeatDTO {
  id: number;
  tierId: string;
  section: string;
  rowLabel: string;
  number: number;
  status: SeatStatus;
}

export function toSeatDTO(seat: SeatRecord, now: Date): SeatDTO {
  return {
    id: seat.id,
    tierId: seat.tierId,
    section: seat.section,
    rowLabel: seat.rowLabel,
    number: seat.number,
    status: currentSeatStatus(seat, now),
  };
}
