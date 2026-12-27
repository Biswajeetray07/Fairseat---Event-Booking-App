import { memo } from "react";
import { cn } from "../../lib/cn";
import { SeatMark, type SeatLook } from "./SeatMark";

interface SeatButtonProps {
  id: number;
  look: SeatLook;
  /** What a screen reader says, for example "Row C, seat 7, available". */
  label: string;
  /** Where the seat is in the grid, so the arrow keys can find its neighbours. */
  row: number;
  column: number;
  /** Only one seat of the grid can be reached with the Tab key. The arrow keys reach the rest. */
  isTabStop: boolean;
  /** Left out for seats that cannot be picked. */
  onToggle?: (id: number) => void;
  onFocus: (id: number) => void;
}

/**
 * One seat on the map. A section can have thousands of these, so it only draws itself again
 * when one of its own values changes.
 */
export const SeatButton = memo(function SeatButton({
  id,
  look,
  label,
  row,
  column,
  isTabStop,
  onToggle,
  onFocus,
}: SeatButtonProps) {
  return (
    <button
      type="button"
      data-row={row}
      data-column={column}
      tabIndex={isTabStop ? 0 : -1}
      aria-label={label}
      aria-pressed={onToggle ? look === "selected" : undefined}
      aria-disabled={onToggle ? undefined : true}
      onClick={onToggle && (() => onToggle(id))}
      onFocus={() => onFocus(id)}
      className={cn(
        "group rounded-lg transition-transform duration-150",
        onToggle ? "cursor-pointer active:scale-90" : "cursor-not-allowed",
        look === "selected" && "animate-seat-pop motion-reduce:animate-none",
      )}
    >
      <SeatMark look={look} />
    </button>
  );
});
