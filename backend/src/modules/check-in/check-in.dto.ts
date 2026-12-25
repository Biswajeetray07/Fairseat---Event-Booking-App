import type { ScannedTicketRecord } from "./check-in.repository.js";

/** What the person at the door sees. It leaves out who owns the ticket. */
export interface CheckedInTicketDTO {
  section: string;
  rowLabel: string;
  number: number;
  tier: string;
  checkedInAt: Date;
}

export interface CheckInProgressDTO {
  opensAt: Date;
  /** How many tickets are valid for the event, used or not. */
  ticketCount: number;
  checkedInCount: number;
}

export function toCheckedInTicketDTO(
  { bookingSeat }: ScannedTicketRecord,
  checkedInAt: Date,
): CheckedInTicketDTO {
  const { section, rowLabel, number, tier } = bookingSeat.seat;
  return { section, rowLabel, number, tier: tier.name, checkedInAt };
}
