import { formatList } from "../../lib/format";
import { seatName } from "../seats/seat-layout";
import type { TicketSeat } from "./check-in.types";

/** For example "Balcony, row C, seat 7. Gold." */
export function describeSeat({ section, rowLabel, number, tier }: TicketSeat): string {
  return `${section}, row ${rowLabel}, seat ${number}. ${tier}.`;
}

/** For several seats at once, for example "Balcony, seats C7 and C8. Floor, seat A1." */
export function describeSeats(seats: TicketSeat[]): string {
  const namesBySection = new Map<string, string[]>();
  for (const seat of seats) {
    const names = namesBySection.get(seat.section) ?? [];
    names.push(seatName(seat));
    namesBySection.set(seat.section, names);
  }
  return [...namesBySection]
    .map(([section, names]) => {
      return `${section}, ${names.length === 1 ? "seat" : "seats"} ${formatList(names)}.`;
    })
    .join(" ");
}
