import {
  CalendarBlankIcon,
  CalendarPlusIcon,
  MapPinIcon,
  PlusIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { Link } from "react-router";
import { Button } from "../../components/ui/Button";
import { ButtonLink } from "../../components/ui/ButtonLink";
import { Container } from "../../components/ui/Container";
import { Skeleton } from "../../components/ui/Skeleton";
import { StateMessage } from "../../components/ui/StateMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { formatDateTime } from "../../lib/format";
import { EventStatusBadge } from "./EventStatusBadge";
import { useOwnEvents } from "./organizer.hooks";
import type { OwnEvent } from "./organizer.types";

function OwnEventRow({ event }: { event: OwnEvent }) {
  return (
    <article className="relative flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 transition duration-250 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift motion-reduce:hover:translate-y-0 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="title-1">
          <Link
            to={`/organizer/events/${event.id}`}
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
      <div className="flex shrink-0">
        <EventStatusBadge status={event.status} />
      </div>
    </article>
  );
}

function OwnEventList() {
  const events = useOwnEvents();

  if (events.isPending) {
    return (
      <div role="status" aria-label="Loading your events" className="flex flex-col gap-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
    );
  }

  if (events.isError) {
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="Your events could not be loaded"
        description={events.error.message}
        action={
          <Button variant="secondary" onClick={() => void events.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  if (events.data.length === 0) {
    return (
      <StateMessage
        icon={CalendarPlusIcon}
        figure="plot"
        title="You have no events yet"
        description="Create your first one. It starts as a draft that only you can see, and you publish it when it is ready."
        action={<ButtonLink to="/organizer/events/new">Create an event</ButtonLink>}
      />
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {events.data.map((event) => (
        <li key={event.id}>
          <OwnEventRow event={event} />
        </li>
      ))}
    </ul>
  );
}

export function OrganizerEventsPage() {
  usePageTitle("My events");

  return (
    <Container className="flex flex-col gap-10 pt-6">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex max-w-2xl flex-col gap-4">
          <h1 className="heading-4 md:heading-3">My events</h1>
          <p className="body-3 text-ink-secondary">
            Your drafts and the events you have published, with the newest first.
          </p>
        </div>
        <ButtonLink to="/organizer/events/new" className="self-start sm:self-auto">
          <PlusIcon size={16} weight="bold" aria-hidden="true" />
          Create an event
        </ButtonLink>
      </div>
      <OwnEventList />
    </Container>
  );
}
