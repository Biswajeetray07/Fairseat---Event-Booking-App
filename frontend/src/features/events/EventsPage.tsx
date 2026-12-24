import { CalendarXIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Container } from "../../components/ui/Container";
import { StateMessage } from "../../components/ui/StateMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import { EventRow } from "./EventRow";
import { EventRowSkeleton } from "./EventRowSkeleton";
import { useUpcomingEvents } from "./useUpcomingEvents";

const SKELETON_ROWS = 4;

function EventList() {
  // Read once, so every row compares against the same moment
  const [now] = useState(() => Date.now());
  const query = useUpcomingEvents();

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading events" className="flex flex-col gap-4">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <EventRowSkeleton key={index} />
        ))}
      </div>
    );
  }

  // Not even the first page arrived
  if (query.isLoadingError) {
    return (
      <StateMessage
        role="alert"
        icon={WarningCircleIcon}
        title="The events could not be loaded"
        description={query.error.message}
        action={
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  const events = query.data.pages.flatMap((page) => page.events);
  if (events.length === 0) {
    return (
      <StateMessage
        icon={CalendarXIcon}
        title="No events are coming up"
        description="New events appear here as soon as an organizer publishes them. Check back soon."
      />
    );
  }

  return (
    <div className="flex flex-col items-center gap-8">
      <ul className="flex w-full flex-col gap-4">
        {events.map((event) => (
          <li key={event.id}>
            <EventRow event={event} now={now} />
          </li>
        ))}
      </ul>

      {/* Only shown when a later page fails. The events that did load stay on screen. */}
      {query.error && (
        <p role="alert" className="body-6 text-danger">
          More events could not be loaded. {query.error.message}
        </p>
      )}
      {query.hasNextPage && (
        <Button
          variant="secondary"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "Loading more events" : "Show more events"}
        </Button>
      )}
    </div>
  );
}

export function EventsPage() {
  usePageTitle("Upcoming events");

  return (
    <Container className="flex flex-col gap-10 pt-16">
      <div className="flex max-w-2xl flex-col gap-4">
        <h1 className="heading-4 md:heading-3">Upcoming events</h1>
        <p className="body-3 text-ink-secondary">
          Every seat is numbered. Pick the ones you want and they are held for 10 minutes while you
          pay.
        </p>
      </div>
      <EventList />
    </Container>
  );
}
