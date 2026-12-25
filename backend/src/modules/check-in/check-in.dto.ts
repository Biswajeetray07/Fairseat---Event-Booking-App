import type { ScannedTicketRecord } from "./check-in.repository.js";

interface SeatDTO {
  section: string;
  rowLabel: string;
  number: number;
  tier: string;
}

/** What the person at the door sees. It leaves out who owns the ticket. */
export interface CheckedInTicketDTO extends SeatDTO {
  checkedInAt: Date;
}

export interface CheckInResultDTO extends CheckedInTicketDTO {
  /** Seats that the same person has an unused ticket for. They can all come in with this scan. */
  others: SeatDTO[];
}

export interface CheckInProgressDTO {
  opensAt: Date;
  /** How many tickets are valid for the event, used or not. */
  ticketCount: number;
  checkedInCount: number;
}

export function toSeatDTO({ bookingSeat }: ScannedTicketRecord): SeatDTO {
  const { section, rowLabel, number, tier } = bookingSeat.seat;
  return { section, rowLabel, number, tier: tier.name };
}

export function toCheckedInTicketDTO(
  ticket: ScannedTicketRecord,
  checkedInAt: Date,
): CheckedInTicketDTO {
  return { ...toSeatDTO(ticket), checkedInAt };
}
