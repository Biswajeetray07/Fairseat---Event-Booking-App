import { ClockCountdownIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "../../../hooks/usePrefersReducedMotion";
import { cn } from "../../../lib/cn";

// A drawing of the seat map for the home page. It is not connected to any event. Only its
// countdown runs, to show what holding seats looks like.

type PreviewSeat = "available" | "held" | "sold" | "yours";

const ROWS = 7;
const SEATS_PER_ROW = 16;
const YOUR_ROW = 3;
const YOUR_SEATS = [7, 8];

const HOLD_SECONDS = 10 * 60;
/** What the countdown shows when the page opens. */
const START_SECONDS = 9 * 60 + 42;

/** A fixed pattern that looks like a sale in progress. */
function seatAt(row: number, seat: number): PreviewSeat {
  if (row === YOUR_ROW && YOUR_SEATS.includes(seat)) return "yours";
  const pattern = (row * 7 + seat * 13) % 10;
  if (pattern < 3) return "sold";
  if (pattern === 3) return "held";
  return "available";
}

const SEAT_STYLES: Record<PreviewSeat, string> = {
  available: "border border-line-strong bg-surface",
  held: "bg-line-strong",
  sold: "bg-ink-tertiary",
  yours: "bg-accent",
};

const LEGEND: { seat: PreviewSeat; label: string }[] = [
  { seat: "available", label: "Available" },
  { seat: "held", label: "Held" },
  { seat: "sold", label: "Sold" },
  { seat: "yours", label: "Yours" },
];

const SEAT_SIZE = "size-3 rounded-xs sm:size-4 sm:rounded-sm lg:size-6 lg:rounded-md";

/** A hold that counts down, and starts again when it has run out. Still for less movement. */
function useSampleCountdown(): number {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [secondsLeft, setSecondsLeft] = useState(START_SECONDS);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const timer = setInterval(
      () => setSecondsLeft((seconds) => (seconds > 1 ? seconds - 1 : HOLD_SECONDS)),
      1000,
    );
    return () => clearInterval(timer);
  }, [prefersReducedMotion]);

  return prefersReducedMotion ? START_SECONDS : secondsLeft;
}

function formatClock(seconds: number): string {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function SeatMapPreview() {
  const secondsLeft = useSampleCountdown();

  return (
    <div
      role="img"
      aria-label="A seat map where two seats in one row are held for you while a countdown runs"
      className="scroll-drift mx-auto w-fit max-w-full rounded-3xl border border-line bg-surface-subtle p-2 shadow-float"
    >
      <div className="flex flex-col items-center gap-6 rounded-2xl border border-line bg-surface p-4 sm:p-6 lg:p-8">
        <div className="caption-4 w-2/3 rounded-full bg-surface-muted py-1 text-center text-ink-tertiary">
          Stage
        </div>

        <div className="flex flex-col gap-1 sm:gap-2">
          {Array.from({ length: ROWS }, (_, row) => (
            <div key={row} className="flex gap-1 sm:gap-2">
              {Array.from({ length: SEATS_PER_ROW }, (_, seat) => (
                <span key={seat} className={cn(SEAT_SIZE, SEAT_STYLES[seatAt(row, seat)])} />
              ))}
            </div>
          ))}
        </div>

        <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:justify-between">
          <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2">
            {LEGEND.map(({ seat, label }) => (
              <li key={seat} className="caption-5 flex items-center gap-2 text-ink-secondary">
                <span className={cn("size-3 rounded-xs", SEAT_STYLES[seat])} />
                {label}
              </li>
            ))}
          </ul>
          <p className="caption-4 flex items-center gap-2 rounded-full bg-accent-subtle px-3 py-1 text-accent tabular-nums">
            <ClockCountdownIcon size={16} aria-hidden="true" />
            Row D, seats 8 and 9 held for {formatClock(secondsLeft)}
          </p>
        </div>
      </div>
    </div>
  );
}
