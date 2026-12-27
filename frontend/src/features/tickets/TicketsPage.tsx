import {
  CalendarBlankIcon,
  MapPinIcon,
  QrCodeIcon,
  TicketIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { useNow } from "../../hooks/useNow";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatDateTime } from "../../lib/format";
import { DownloadEventTickets } from "./DownloadEventTickets";
import { splitTickets } from "./ticket-groups";
import { useTickets } from "./tickets.hooks";
import type { Ticket } from "./tickets.types";

function TicketRow({ ticket }: { ticket: Ticket }) {
  return (
    <article className="relative flex items-center justify-between gap-4 rounded-xl bg-surface-subtle py-2 pr-2 pl-3 transition-colors hover:bg-surface-muted has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent">
      <div className="flex flex-col">
        <h3 className="body-4">
          <Link
            to={`/tickets/${ticket.id}`}
            className="outline-none after:absolute after:inset-0 after:rounded-xl"
          >
            Row {ticket.rowLabel}, seat {ticket.number}
          </Link>
        </h3>
        <span className="caption-2 text-ink-secondary">
          {ticket.section} · {ticket.tier}
          {ticket.checkedInAt && " · Used"}
          {ticket.share && " · Waiting for a friend"}
          {ticket.isListed && " · Offered for return"}
        </span>
      </div>
      <span className="caption-1 flex items-center gap-2 rounded-sm bg-surface px-3 py-2 text-ink">
        <QrCodeIcon size={16} aria-hidden="true" />
        Show ticket
      </span>
    </article>
  );
}

interface EventGroupsProps {
  /** The tickets of each event. */
  groups: Ticket[][];
  isPast?: boolean;
}

function EventGroups({ groups, isPast = false }: EventGroupsProps) {
  const TitleTag = isPast ? "h3" : "h2";

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => {
        const { event } = group[0];
        const canDownloadAll =
          !isPast && group.length > 1 && group.some((ticket) => !ticket.checkedInAt);
        return (
          <section
            key={event.id}
            aria-label={event.title}
            className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-4 md:p-6"
          >
            <div className="flex flex-col gap-2">
              <TitleTag className="title-1">{event.title}</TitleTag>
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
            <ul className="grid gap-2 md:grid-cols-2">
              {group.map((ticket) => (
                <li key={ticket.id}>
                  <TicketRow ticket={ticket} />
                </li>
              ))}
            </ul>
            {canDownloadAll && <DownloadEventTickets eventId={event.id} count={group.length} />}
          </section>
        );
      })}
    </div>
  );
}

function TicketList() {
  const tickets = useTickets();
  const now = useNow();

  if (tickets.isPending) {
    return (
      <div role="status" aria-label="Loading your tickets" className="flex flex-col gap-4">
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  }

  if (tickets.isError) {
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="Your tickets could not be loaded"
        description={tickets.error.message}
        action={
          <Button variant="secondary" onClick={() => void tickets.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  if (tickets.data.length === 0) {
    return (
      <StateMessage
        icon={TicketIcon}
        figure="drawer"
        title="You have no tickets yet"
        description="A ticket appears here for every seat, as soon as the payment for it is confirmed."
        action={<ButtonLink to="/events">Browse events</ButtonLink>}
      />
    );
  }

  const { upcoming, past } = splitTickets(tickets.data, now);
  return (
    <div className="flex flex-col gap-10">
      {upcoming.length > 0 ? (
        <EventGroups groups={upcoming} />
      ) : (
        <p className="body-3 text-ink-secondary">You have no tickets for an upcoming event.</p>
      )}
      {past.length > 0 && (
        <section aria-labelledby="past-events-title" className="flex flex-col gap-4">
          <h2 id="past-events-title" className="heading-6">
            Past events
          </h2>
          <EventGroups groups={past} isPast />
        </section>
      )}
    </div>
  );
}

export function TicketsPage() {
  usePageTitle("My tickets");

  return (
    <Container className="flex flex-col gap-10 pt-6">
      <div className="flex max-w-2xl flex-col gap-4">
        <h1 className="heading-4 md:heading-3">My tickets</h1>
        <p className="body-3 text-ink-secondary">
          The tickets you bought and the ones friends gave you, with the soonest event first.
        </p>
      </div>
      <TicketList />
    </Container>
  );
}
