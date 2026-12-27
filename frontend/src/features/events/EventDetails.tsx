import {
  ArrowLeftIcon,
  CalendarBlankIcon,
  MapPinIcon,
  TicketIcon,
  UserCircleIcon,
} from "@phosphor-icons/react";
import { Badge } from "../../components/ui/Badge";
import { FormMessage } from "../../components/ui/FormMessage";
import { TextLink } from "../../components/ui/TextLink";
import { cn } from "../../lib/cn";
import { formatDateTime, formatMoney } from "../../lib/format";
import { EVENT_CATEGORIES } from "./event-categories";
import type { EventDetail } from "./events.types";

export type SaleState = "not-open" | "open" | "paused" | "closed";

/** The top of the event page: what, when, where and for how much. */
export function EventDetails({ event, sale }: { event: EventDetail; sale: SaleState }) {
  const { label, icon: CategoryIcon } = EVENT_CATEGORIES[event.category];

  return (
    <header className="flex flex-col gap-6">
      <TextLink to="/events" className="body-5 flex items-center gap-1 self-start">
        <ArrowLeftIcon size={16} aria-hidden="true" />
        All events
      </TextLink>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div
          className={cn(
            "flex flex-col gap-4",
            event.posterUrl ? "lg:col-span-7" : "max-w-3xl lg:col-span-12",
          )}
        >
          <div className="flex">
            <Badge>
              <CategoryIcon size={12} aria-hidden="true" />
              {label}
            </Badge>
          </div>
          <h1 className="heading-4 md:heading-3">{event.title}</h1>
          <ul className="body-3 flex flex-col gap-x-6 gap-y-2 text-ink-secondary md:flex-row md:flex-wrap">
            <li className="flex items-center gap-2">
              <CalendarBlankIcon size={20} className="shrink-0" aria-hidden="true" />
              {formatDateTime(event.startsAt, event.timeZone)}
            </li>
            <li className="flex items-center gap-2">
              <MapPinIcon size={20} className="shrink-0" aria-hidden="true" />
              {event.venue}, {event.city}
            </li>
            <li className="flex items-center gap-2">
              <TicketIcon size={20} className="shrink-0" aria-hidden="true" />
              Up to {event.ticketLimit} tickets per person
            </li>
            {event.organizerName && (
              <li className="flex items-center gap-2">
                <UserCircleIcon size={20} className="shrink-0" aria-hidden="true" />
                Organized by {event.organizerName}
              </li>
            )}
          </ul>
          {event.description && <p className="body-3 text-ink-secondary">{event.description}</p>}
        </div>
        {event.posterUrl && (
          <img
            src={event.posterUrl}
            alt={`Poster of ${event.title}`}
            className="aspect-video w-full rounded-2xl border border-line object-cover shadow-soft lg:col-span-5"
          />
        )}
      </div>

      <ul aria-label="Prices" className="flex flex-wrap gap-2">
        {event.priceTiers.map((tier) => (
          <li
            key={tier.id}
            className="flex items-baseline gap-2 rounded-full border border-line bg-surface px-4 py-2 shadow-xs"
          >
            <span className="body-5">{tier.name}</span>
            <span className="body-4 tabular-nums">{formatMoney(tier.price, tier.currency)}</span>
          </li>
        ))}
      </ul>

      {sale === "not-open" && (
        <FormMessage tone="info">
          Ticket sales open on {formatDateTime(event.salesOpenAt, event.timeZone)}. Until then you
          can look at the seats, but not pick them.
        </FormMessage>
      )}
      {sale === "paused" && (
        <FormMessage tone="info">
          The organizer has paused ticket sales. Tickets that were sold stay valid, and you can
          still pay for seats that you are holding. This page tells you when sales go on.
        </FormMessage>
      )}
      {sale === "closed" && (
        <FormMessage tone="info">
          This event has started, so its tickets are no longer on sale.
        </FormMessage>
      )}
    </header>
  );
}
