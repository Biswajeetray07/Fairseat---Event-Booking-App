import { CalendarBlankIcon, TicketIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { formatCount, formatDateTime, formatMoney } from "../../lib/format";
import { statusLabel } from "./booking-status";
import type { Booking } from "./bookings.types";

/** One booking in the list. The whole card opens the booking. */
export function BookingRow({ booking, now }: { booking: Booking; now: number }) {
  const { text, tone } = statusLabel(booking, now);

  return (
    <article className="relative flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 transition duration-250 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift motion-reduce:hover:translate-y-0 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="title-1">
          <Link
            to={`/bookings/${booking.id}`}
            className="outline-none after:absolute after:inset-0 after:rounded-2xl"
          >
            {booking.event.title}
          </Link>
        </h2>
        <ul className="body-6 flex flex-col gap-x-6 gap-y-1 text-ink-secondary md:flex-row md:flex-wrap">
          <li className="flex items-center gap-2">
            <CalendarBlankIcon size={16} className="shrink-0" aria-hidden="true" />
            {formatDateTime(booking.event.startsAt, booking.event.timeZone)}
          </li>
          <li className="flex items-center gap-2 tabular-nums">
            <TicketIcon size={16} className="shrink-0" aria-hidden="true" />
            {formatCount(booking.seats.length, "seat")} ·{" "}
            {formatMoney(booking.total, booking.currency)}
          </li>
        </ul>
      </div>
      <div className="flex shrink-0">
        <Badge tone={tone}>{text}</Badge>
      </div>
    </article>
  );
}
