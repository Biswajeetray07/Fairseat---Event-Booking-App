import { CalendarBlankIcon, MapPinIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { Badge } from "../../components/ui/Badge";
import { formatDateTime, formatDayAndMonth, formatMoney } from "../../lib/format";
import { EVENT_CATEGORIES } from "./event-categories";
import type { EventSummary } from "./events.types";

interface EventRowProps {
  event: EventSummary;
  /** The current time in milliseconds, to tell whether sales have opened. */
  now: number;
}

export function EventRow({ event, now }: EventRowProps) {
  const { day, month } = formatDayAndMonth(event.startsAt, event.timeZone);
  const { label, icon: CategoryIcon } = EVENT_CATEGORIES[event.category];
  const isOnSale = Date.parse(event.salesOpenAt) <= now;

  return (
    <article className="relative flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 transition duration-250 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift motion-reduce:hover:translate-y-0 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent sm:flex-row sm:items-center sm:gap-6 sm:p-6">
      {event.posterUrl && (
        // The title next to it says the same, so screen readers can skip the picture
        <img
          src={event.posterUrl}
          alt=""
          loading="lazy"
          className="aspect-video w-full shrink-0 rounded-xl object-cover sm:h-16 sm:w-28"
        />
      )}
      <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-xl bg-surface-muted">
        <span className="caption-3 text-ink-tertiary uppercase">{month}</span>
        <span className="heading-5 tabular-nums">{day}</span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="title-1">
          {/* The link covers the whole card, so a click anywhere on it opens the event */}
          <Link
            to={`/events/${event.id}`}
            className="outline-none after:absolute after:inset-0 after:rounded-2xl"
          >
            {event.title}
          </Link>
        </h2>
        <ul className="body-6 flex flex-col gap-x-6 gap-y-1 text-ink-secondary md:flex-row md:flex-wrap">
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

      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 sm:flex-col sm:items-end">
        <Badge>
          <CategoryIcon size={12} aria-hidden="true" />
          {label}
        </Badge>
        <p className="body-4 tabular-nums">
          From {formatMoney(event.startingPrice, event.currency)}
        </p>
        {!isOnSale && (
          <Badge tone="warning">On sale {formatDateTime(event.salesOpenAt, event.timeZone)}</Badge>
        )}
      </div>
    </article>
  );
}
