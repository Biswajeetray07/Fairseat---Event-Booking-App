import { XIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { FormMessage } from "../../components/ui/FormMessage";
import { formatCount } from "../../lib/format";
import type { HoldProblem } from "./hold-problems";

export const HOLD_PANEL_ID = "hold-panel";

export interface PickedSeat {
  id: number;
  /** For example "C7". */
  name: string;
  section: string;
  priceLabel: string;
}

/** The main button of the event page. The panel and the bar on phones show the same one. */
export interface HoldButton {
  label: string;
  isDisabled: boolean;
  onClick: () => void;
}

interface HoldPanelProps {
  seats: PickedSeat[];
  totalLabel: string;
  ticketLimit: number;
  /** Something the visitor should know, such as a seat that was just taken. */
  notice?: string;
  problem?: HoldProblem;
  /** Set when the visitor is already holding seats for this event. */
  activeHold?: { bookingId: string; seatCount: number };
  /** For example "8:12". Only for events with a waiting room. */
  timeToPick?: string;
  button: HoldButton;
  onRemove: (id: number) => void;
}

/** Lists the seats the visitor has picked, with the button that holds them. */
export function HoldPanel({
  seats,
  totalLabel,
  ticketLimit,
  notice,
  problem,
  activeHold,
  timeToPick,
  button,
  onRemove,
}: HoldPanelProps) {
  return (
    <aside
      id={HOLD_PANEL_ID}
      aria-labelledby="hold-panel-title"
      className="flex scroll-mt-24 flex-col gap-6 rounded-2xl border border-line bg-surface p-4 shadow-soft md:p-6 lg:sticky lg:top-24"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="hold-panel-title" className="heading-6">
          Your seats
        </h2>
        {timeToPick && (
          <p className="caption-2 text-ink-secondary">
            <span className="body-4 text-ink tabular-nums">{timeToPick}</span> left to pick
          </p>
        )}
      </div>

      {activeHold ? (
        <FormMessage tone="info">
          You are holding {formatCount(activeHold.seatCount, "seat")} for this event. Pay for them
          or release them before you pick others.{" "}
          <Link
            to={`/bookings/${activeHold.bookingId}`}
            className="rounded-sm font-semibold text-ink underline underline-offset-4"
          >
            Go to your booking
          </Link>
        </FormMessage>
      ) : seats.length === 0 ? (
        <p className="body-6 text-ink-secondary">
          Pick up to {ticketLimit} seats on the map. Nothing is held until you press the button
          below.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {seats.map((seat) => (
              <li
                key={seat.id}
                className="flex animate-settle items-center justify-between gap-3 rounded-xl bg-surface-subtle py-2 pr-2 pl-3 motion-reduce:animate-fade-in"
              >
                <div className="flex flex-col">
                  <span className="body-4">Seat {seat.name}</span>
                  <span className="caption-2 text-ink-secondary">{seat.section}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="body-5 tabular-nums">{seat.priceLabel}</span>
                  <button
                    type="button"
                    aria-label={`Remove seat ${seat.name}`}
                    onClick={() => onRemove(seat.id)}
                    className="flex size-8 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink"
                  >
                    <XIcon size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-4">
            <span className="body-3 text-ink-secondary">Total</span>
            <span className="heading-6 tabular-nums">{totalLabel}</span>
          </div>
        </>
      )}

      {notice && <FormMessage tone="info">{notice}</FormMessage>}
      {problem && (
        <FormMessage tone="error">
          {problem.message}{" "}
          {problem.bookingId && (
            <Link
              to={`/bookings/${problem.bookingId}`}
              className="rounded-sm font-semibold underline underline-offset-4"
            >
              Go to your booking
            </Link>
          )}
        </FormMessage>
      )}

      <div className="flex flex-col gap-2">
        <Button disabled={button.isDisabled} onClick={button.onClick}>
          {button.label}
        </Button>
        <p className="caption-2 text-ink-tertiary">
          Nothing is charged at this step. Your seats are held while you pay.
        </p>
      </div>
    </aside>
  );
}
