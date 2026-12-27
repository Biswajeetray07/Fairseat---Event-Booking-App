import { CalendarBlankIcon, MapPinIcon } from "@phosphor-icons/react";
import { formatDateTime, formatMoney } from "../../lib/format";
import type { Booking } from "./bookings.types";

/** The event, the seats and the total of a booking. */
export function BookingSummary({ booking }: { booking: Booking }) {
  const { event, seats, total, currency } = booking;

  return (
    <section
      aria-label="Booking details"
      className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 shadow-soft md:p-6"
    >
      <div className="flex flex-col gap-2">
        <h2 className="title-1">{event.title}</h2>
        <ul className="body-6 flex flex-col gap-1 text-ink-secondary">
          <li className="flex items-center gap-2">
            <CalendarBlankIcon size={16} className="shrink-0" aria-hidden="true" />
            {formatDateTime(event.startsAt, event.timeZone)}
          </li>
          <li className="flex items-center gap-2">
            <MapPinIcon size={16} className="shrink-0" aria-hidden="true" />
            {event.venue}, {event.city}
          </li>
        </ul>
      </div>

      <ul className="flex flex-col gap-2">
        {seats.map((seat) => (
          <li
            key={seat.id}
            className="flex items-center justify-between gap-4 rounded-xl bg-surface-subtle px-3 py-2"
          >
            <div className="flex flex-col">
              <span className="body-4">
                Row {seat.rowLabel}, seat {seat.number}
              </span>
              <span className="caption-2 text-ink-secondary">
                {seat.section} · {seat.tier}
              </span>
              {seat.refund && (
                <span className="caption-2 text-ink-secondary">
                  {seat.refund.status === "SUCCEEDED"
                    ? `Returned, and ${formatMoney(seat.refund.amount, currency)} was sent back`
                    : `Returned, and ${formatMoney(seat.refund.amount, currency)} is on its way back`}
                </span>
              )}
            </div>
            <span className="body-5 tabular-nums">{formatMoney(seat.price, currency)}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-4">
        <span className="body-3 text-ink-secondary">Total</span>
        <span className="heading-6 tabular-nums">{formatMoney(total, currency)}</span>
      </div>
    </section>
  );
}
