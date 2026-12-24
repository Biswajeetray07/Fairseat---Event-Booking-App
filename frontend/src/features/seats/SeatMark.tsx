import { CheckIcon, ClockIcon, XIcon } from "@phosphor-icons/react";
import { cn } from "../../lib/cn";

export type SeatLook = "available" | "selected" | "held" | "sold";

/** Each look has its own symbol, so nobody has to tell seats apart by colour alone. */
const LOOKS: Record<SeatLook, string> = {
  available:
    "border border-line-control bg-surface group-hover:border-ink group-hover:bg-surface-muted",
  selected: "bg-accent text-ink-inverted",
  held: "bg-line-strong text-ink-secondary",
  sold: "bg-ink-tertiary text-ink-inverted",
};

/** The square that stands for one seat, on the map and in its legend. */
export function SeatMark({ look }: { look: SeatLook }) {
  return (
    <span
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-md transition-colors",
        LOOKS[look],
      )}
    >
      {look === "selected" && <CheckIcon size={14} weight="bold" aria-hidden="true" />}
      {look === "held" && <ClockIcon size={14} weight="bold" aria-hidden="true" />}
      {look === "sold" && <XIcon size={14} weight="bold" aria-hidden="true" />}
    </span>
  );
}
