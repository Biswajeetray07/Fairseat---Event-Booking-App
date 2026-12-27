import { CheckIcon, ClockIcon, TicketIcon, XIcon, type Icon } from "@phosphor-icons/react";
import { cn } from "../../lib/cn";

/** "own-hold" and "own-ticket" are the visitor's seats: waiting to be paid for, and paid. */
export type SeatLook = "available" | "selected" | "own-hold" | "own-ticket" | "held" | "sold";

/** Each look has its own symbol or outline, so nobody has to go by colour alone. */
const LOOKS: Record<SeatLook, { icon?: Icon; className: string }> = {
  available: {
    className:
      "border border-line-control bg-surface group-hover:border-ink group-hover:bg-surface-muted",
  },
  selected: { icon: CheckIcon, className: "bg-accent text-ink-inverted shadow-xs" },
  "own-hold": {
    icon: ClockIcon,
    className: "border-2 border-accent bg-accent-subtle text-accent",
  },
  "own-ticket": { icon: TicketIcon, className: "bg-success text-ink-inverted" },
  held: { icon: ClockIcon, className: "bg-line-strong text-ink-secondary" },
  sold: { icon: XIcon, className: "bg-ink-tertiary text-ink-inverted" },
};

/** The square that stands for one seat, on the map and in its legend. */
export function SeatMark({ look }: { look: SeatLook }) {
  const { icon: LookIcon, className } = LOOKS[look];
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150",
        className,
      )}
    >
      {LookIcon && <LookIcon size={14} weight="bold" aria-hidden="true" />}
    </span>
  );
}
