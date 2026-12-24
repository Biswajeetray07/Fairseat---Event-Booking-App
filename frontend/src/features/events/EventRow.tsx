import { CalendarBlankIcon, MapPinIcon } from "@phosphor-icons/react";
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
  const { day, month } = formatDayAndMonth(event.startsAt);
  const { label, icon: CategoryIcon } = EVENT_CATEGORIES[event.category];
  const isOnSale = Date.parse(event.salesOpenAt) <= now;

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
      <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-xl bg-surface-muted">
        <span className="caption-3 text-ink-tertiary uppercase">{month}</span>
        <span className="heading-5 tabular-nums">{day}</span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="title-1">{event.title}</h2>
        <ul className="body-6 flex flex-col gap-x-6 gap-y-1 text-ink-secondary md:flex-row md:flex-wrap">
          <li className="flex items-center gap-2">
            <CalendarBlankIcon size={16} className="shrink-0" aria-hidden="true" />
            {formatDateTime(event.startsAt)}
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
        {!isOnSale && <Badge tone="warning">On sale {formatDateTime(event.salesOpenAt)}</Badge>}
      </div>
    </article>
  );
}
