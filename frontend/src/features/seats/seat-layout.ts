import type { Seat, SeatStatus } from "./seats.types";

export interface SeatRow {
  label: string;
  seatIds: number[];
}

/** One block of the venue. All its seats have the same price. */
export interface SeatSection {
  name: string;
  tierId: string;
  rows: SeatRow[];
  seatIds: number[];
}

/** Sorts the seats into sections and rows. The API sends them in exactly that order. */
export function buildSections(seats: Seat[]): SeatSection[] {
  const sections: SeatSection[] = [];

  for (const seat of seats) {
    let section = sections.at(-1);
    if (section?.name !== seat.section) {
      section = { name: seat.section, tierId: seat.tierId, rows: [], seatIds: [] };
      sections.push(section);
    }

    let row = section.rows.at(-1);
    if (row?.label !== seat.rowLabel) {
      row = { label: seat.rowLabel, seatIds: [] };
      section.rows.push(row);
    }

    row.seatIds.push(seat.id);
    section.seatIds.push(seat.id);
  }
  return sections;
}

/** A seat whose hold has run out counts as available, even though it still says HELD. */
export function seatStatusAt(seat: Seat, serverNow: number): SeatStatus {
  const holdRanOut =
    seat.status === "HELD" &&
    seat.holdExpiresAt !== null &&
    Date.parse(seat.holdExpiresAt) <= serverNow;
  return holdRanOut ? "AVAILABLE" : seat.status;
}

/** ALL_HELD means that unpaid seats can still come back. */
export function seatsLeftAt(
  seats: Iterable<Seat>,
  serverNow: number,
): "FREE" | "ALL_HELD" | "SOLD_OUT" {
  let isAnyHeld = false;
  for (const seat of seats) {
    const status = seatStatusAt(seat, serverNow);
    if (status === "AVAILABLE") return "FREE";
    if (status === "HELD") isAnyHeld = true;
  }
  return isAnyHeld ? "ALL_HELD" : "SOLD_OUT";
}

/** For example "C7". */
export function seatName(seat: Pick<Seat, "rowLabel" | "number">): string {
  return `${seat.rowLabel}${seat.number}`;
}

interface SeatPosition {
  row: number;
  column: number;
}

/** Where an arrow key, Home or End moves the keyboard focus. Null if it does not move. */
export function neighbourSeat(
  key: string,
  { row, column }: SeatPosition,
  rows: SeatRow[],
): SeatPosition | null {
  const lastColumn = rows[row].seatIds.length - 1;
  const target = { row, column };

  if (key === "ArrowLeft") target.column -= 1;
  else if (key === "ArrowRight") target.column += 1;
  else if (key === "ArrowUp") target.row -= 1;
  else if (key === "ArrowDown") target.row += 1;
  else if (key === "Home") target.column = 0;
  else if (key === "End") target.column = lastColumn;
  else return null;

  if (target.row < 0 || target.row >= rows.length) return null;
  // Rows can differ in length
  target.column = Math.min(target.column, rows[target.row].seatIds.length - 1);
  if (target.column < 0 || (target.row === row && target.column === column)) return null;
  return target;
}
