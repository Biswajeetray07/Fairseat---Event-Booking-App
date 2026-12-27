import { useState } from "react";
import { Badge } from "../../components/ui/Badge";
import { cn } from "../../lib/cn";
import { seatStatusAt, type SeatSection } from "./seat-layout";
import { SeatGrid } from "./SeatGrid";
import { SeatMark, type SeatLook } from "./SeatMark";
import type { Seat } from "./seats.types";
import type { Connection } from "./useSeatPicker";

const LEGEND: { look: SeatLook; label: string }[] = [
  { look: "available", label: "Available" },
  { look: "selected", label: "Picked" },
  { look: "own-hold", label: "Held by you" },
  { look: "own-ticket", label: "Booked by you" },
  { look: "held", label: "Held" },
  { look: "sold", label: "Sold" },
];

/** The looks that make sense for someone who is only watching. */
const WATCHING_LOOKS: SeatLook[] = ["available", "held", "sold"];

interface SeatMapProps {
  title?: string;
  /** For people who cannot pick seats here at all. */
  isWatching?: boolean;
  sections: SeatSection[];
  seatsById: Map<number, Seat>;
  /** The price of each tier, ready to show, by tier ID. */
  tierLabels: Map<string, string>;
  serverNow: number;
  selectedIds: ReadonlySet<number>;
  /** Seats the visitor already holds or has bought. */
  ownSeatIds: ReadonlySet<number>;
  connection: Connection;
  canPick: boolean;
  onToggle: (id: number) => void;
}

/** The live seat map: a choice of sections, and the seats of the chosen one. */
export function SeatMap({
  title = "Choose your seats",
  isWatching = false,
  sections,
  seatsById,
  tierLabels,
  serverNow,
  selectedIds,
  ownSeatIds,
  connection,
  canPick,
  onToggle,
}: SeatMapProps) {
  const [sectionIndex, setSectionIndex] = useState(0);
  const section = sections[Math.min(sectionIndex, sections.length - 1)];

  const availableIn = ({ seatIds }: SeatSection) =>
    seatIds.filter((id) => {
      const seat = seatsById.get(id);
      return seat !== undefined && seatStatusAt(seat, serverNow) === "AVAILABLE";
    }).length;

  return (
    <section
      aria-labelledby="seat-map-title"
      className="flex min-w-0 flex-col gap-6 rounded-2xl border border-line bg-surface p-4 shadow-soft md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="seat-map-title" className="heading-6">
          {title}
        </h2>
        {connection === "live" ? (
          <Badge tone="success">
            <span className="size-2 rounded-full bg-success" />
            Live
          </Badge>
        ) : (
          <Badge tone="warning">Reconnecting</Badge>
        )}
      </div>

      {sections.length > 1 && (
        <div className="grid gap-2 sm:grid-cols-3">
          {sections.map((option, index) => (
            <button
              key={option.name}
              type="button"
              aria-pressed={option === section}
              onClick={() => setSectionIndex(index)}
              className={cn(
                "flex flex-col gap-1 rounded-xl border p-3 text-left transition duration-150 active:scale-[0.98]",
                option === section
                  ? "border-ink bg-surface shadow-soft"
                  : "border-line hover:border-line-strong hover:bg-surface-subtle",
              )}
            >
              <span className="body-4">{option.name}</span>
              <span className="caption-2 text-ink-secondary">{tierLabels.get(option.tierId)}</span>
              <span className="caption-5 text-ink-tertiary tabular-nums">
                {availableIn(option)} of {option.seatIds.length} available
              </span>
            </button>
          ))}
        </div>
      )}

      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {LEGEND.filter(({ look }) => !isWatching || WATCHING_LOOKS.includes(look)).map(
          ({ look, label }) => (
            <li key={look} className="caption-2 flex items-center gap-2 text-ink-secondary">
              <SeatMark look={look} />
              {label}
            </li>
          ),
        )}
      </ul>

      {/* Wide sections scroll sideways inside this box, so the page itself never does */}
      <div className="overflow-x-auto rounded-xl bg-surface-subtle p-4">
        <div className="mx-auto flex w-max flex-col items-center gap-6 rounded-xl bg-surface p-4 shadow-xs">
          <div className="caption-4 self-stretch rounded-full bg-surface-muted py-1 text-center text-ink-tertiary">
            Stage
          </div>
          <SeatGrid
            key={section.name}
            section={section}
            seatsById={seatsById}
            serverNow={serverNow}
            selectedIds={selectedIds}
            ownSeatIds={ownSeatIds}
            canPick={canPick}
            onToggle={onToggle}
          />
        </div>
      </div>
    </section>
  );
}
