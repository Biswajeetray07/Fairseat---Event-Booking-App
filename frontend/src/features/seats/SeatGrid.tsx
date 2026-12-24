import { useState } from "react";
import { neighbourSeat, seatStatusAt, type SeatSection } from "./seat-layout";
import { SeatButton } from "./SeatButton";
import type { SeatLook } from "./SeatMark";
import type { Seat, SeatStatus } from "./seats.types";

const STATUS_LOOKS: Record<SeatStatus, SeatLook> = {
  AVAILABLE: "available",
  HELD: "held",
  SOLD: "sold",
};

/** What a screen reader says. */
const LOOK_NAMES: Record<SeatLook, string> = {
  available: "available",
  selected: "picked by you",
  "own-hold": "held by you, not paid yet",
  "own-ticket": "booked by you",
  held: "held by someone",
  sold: "sold",
};

/** Goes by the live status, because the visitor's list of bookings can be a little behind. */
function lookOf(status: SeatStatus, isSelected: boolean, isOwn: boolean): SeatLook {
  if (isOwn && status === "HELD") return "own-hold";
  if (isOwn && status === "SOLD") return "own-ticket";
  return isSelected ? "selected" : STATUS_LOOKS[status];
}

interface SeatGridProps {
  section: SeatSection;
  seatsById: Map<number, Seat>;
  serverNow: number;
  selectedIds: ReadonlySet<number>;
  /** Seats the visitor already holds or has bought. */
  ownSeatIds: ReadonlySet<number>;
  /** False while tickets are not on sale. The seats are then only shown. */
  canPick: boolean;
  onToggle: (id: number) => void;
}

/** The rows of one section. Tab reaches the grid, and the arrow keys move between seats. */
export function SeatGrid({
  section,
  seatsById,
  serverNow,
  selectedIds,
  ownSeatIds,
  canPick,
  onToggle,
}: SeatGridProps) {
  const [tabStopId, setTabStopId] = useState(section.seatIds[0]);

  return (
    <div
      role="group"
      aria-label={`Seats in ${section.name}. Use the arrow keys to move between seats.`}
      className="flex w-max flex-col gap-1"
      onKeyDown={(event) => {
        if (!(event.target instanceof HTMLElement)) return;
        const { row, column } = event.target.dataset;
        if (row === undefined || column === undefined) return;

        const position = { row: Number(row), column: Number(column) };
        const next = neighbourSeat(event.key, position, section.rows);
        if (!next) return;

        event.preventDefault();
        event.currentTarget
          .querySelector<HTMLElement>(`[data-row="${next.row}"][data-column="${next.column}"]`)
          ?.focus();
      }}
    >
      {section.rows.map((row, rowIndex) => (
        <div key={row.label} className="flex items-center gap-1">
          {/* Stays in view while the row scrolls sideways */}
          <span
            aria-hidden="true"
            className="caption-4 sticky left-0 z-10 w-8 shrink-0 bg-surface text-ink-tertiary"
          >
            {row.label}
          </span>
          {row.seatIds.map((id, column) => {
            const seat = seatsById.get(id);
            if (!seat) return null;

            const status = seatStatusAt(seat, serverNow);
            const look = lookOf(status, selectedIds.has(id), ownSeatIds.has(id));
            return (
              <SeatButton
                key={id}
                id={id}
                look={look}
                label={`Row ${seat.rowLabel}, seat ${seat.number}, ${LOOK_NAMES[look]}`}
                row={rowIndex}
                column={column}
                isTabStop={id === tabStopId}
                onToggle={canPick && status === "AVAILABLE" ? onToggle : undefined}
                onFocus={setTabStopId}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
