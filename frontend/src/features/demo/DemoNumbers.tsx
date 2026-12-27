import { cn } from "../../lib/cn";
import { formatCount, formatNumber } from "../../lib/format";
import type { Demo, DemoRun } from "./demo.types";

interface FigureProps {
  label: string;
  value: string;
  note: string;
  /** Takes up a whole row. */
  isWide?: boolean;
}

function Figure({ label, value, note, isWide }: FigureProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4",
        isWide && "col-span-2",
      )}
    >
      <dt className="caption-2 text-ink-secondary">{label}</dt>
      <dd className="heading-5 tabular-nums">{value}</dd>
      <dd className="caption-5 text-ink-tertiary tabular-nums">{note}</dd>
    </div>
  );
}

/** How long the whole run takes, counting up while it is going on. */
function describeRunTime(run: DemoRun, serverNow: number): { value: string; note: string } {
  // The server that ran it went away and never said when it ended
  if (!run.isRunning && !run.finishedAt) return { value: "Not known", note: "it was cut off" };

  const endedAt = run.finishedAt ? Date.parse(run.finishedAt) : serverNow;
  const seconds = Math.max(0, Math.round((endedAt - Date.parse(run.startedAt)) / 1000));
  return {
    value: formatCount(seconds, "second"),
    note: run.isRunning
      ? "since someone pressed the button"
      : run.stats.phase === "SOLD_OUT"
        ? "from pressing the button until every seat was sold and checked"
        : "until it was stopped",
  };
}

interface DemoNumbersProps {
  demo: Demo;
  run: DemoRun;
  /** The time on the server's clock, in milliseconds. */
  serverNow: number;
}

/** What the server has counted in this run so far. */
export function DemoNumbers({ demo, run, serverNow }: DemoNumbersProps) {
  const { stats } = run;
  const runTime = describeRunTime(run, serverNow);
  const isChecked = stats.doubleBookings !== null;

  return (
    <section aria-labelledby="demo-numbers-title" className="flex flex-col gap-4">
      <h2 id="demo-numbers-title" className="heading-6">
        What is happening
      </h2>
      <dl className="grid grid-cols-2 gap-2">
        <Figure
          label="In the waiting room"
          value={formatNumber(stats.joined)}
          note={`of ${formatNumber(demo.buyers + demo.bots)} who want in`}
        />
        <Figure
          label="Let in so far"
          value={formatNumber(stats.letIn)}
          note="in the order of a random draw"
        />
        <Figure
          label="Seats sold"
          value={formatNumber(stats.seatsSold)}
          note={`of ${formatNumber(demo.seats)}, ${formatNumber(stats.seatsGivenBack)} given back`}
        />
        <Figure
          label="Seat already taken"
          value={formatNumber(stats.seatTaken)}
          note="times someone else was faster"
        />
        <Figure
          label="Bots turned away"
          value={formatNumber(stats.botRefused)}
          note={
            stats.botPlaces === null
              ? `${formatNumber(stats.botRequests)} requests from ${formatNumber(demo.bots)} bots`
              : `${formatNumber(stats.botRequests)} requests gave ${formatNumber(demo.bots)} bots ${formatNumber(stats.botPlaces)} places`
          }
        />
        <Figure
          label="Time to hold a seat"
          value={stats.holdP95Ms === null ? "Not yet" : `${formatNumber(stats.holdP95Ms)} ms`}
          note="or less, for 95% of the holds"
        />
        <Figure label="Time for the whole sale" {...runTime} isWide />
      </dl>
      <div className="dark-glow flex flex-col gap-2 rounded-2xl bg-surface-inverted p-6 shadow-lift">
        <h3 className="caption-1 text-ink-inverted-secondary">Seats sold twice</h3>
        <p className="heading-3 text-ink-inverted tabular-nums">
          {stats.doubleBookings === null ? "Counting" : formatNumber(stats.doubleBookings)}
        </p>
        <p className="body-6 text-ink-inverted-secondary">
          {isChecked
            ? "Counted in the database after the last sale."
            : "We count them in the database when the rush is over."}
        </p>
      </div>
    </section>
  );
}
