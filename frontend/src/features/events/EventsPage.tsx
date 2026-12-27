import { CalendarXIcon, MagnifyingGlassIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../../components/ui/Button";
import { Container } from "../../components/ui/Container";
import { StateMessage } from "../../components/ui/StateMessage";
import { usePageTitle } from "../../hooks/usePageTitle";
import {
  hasFilters,
  NO_FILTERS,
  readFilters,
  writeFilters,
  type EventFilters,
} from "./event-filters";
import { EventRow } from "./EventRow";
import { EventRowSkeleton } from "./EventRowSkeleton";
import { EventSearch } from "./EventSearch";
import { useUpcomingEvents } from "./useUpcomingEvents";

const SKELETON_ROWS = 4;

interface EventListProps {
  filters: EventFilters;
  onClear: () => void;
}

function EventList({ filters, onClear }: EventListProps) {
  // Read once, so every row compares against the same moment
  const [now] = useState(() => Date.now());
  const query = useUpcomingEvents(filters);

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
  if (events.length === 0 && hasFilters(filters)) {
    return (
      <StateMessage
        role="status"
        icon={MagnifyingGlassIcon}
        figure="loupe"
        title="No events match your search"
        description="Check the spelling, use fewer words, or choose another category or date."
        action={
          <Button variant="secondary" onClick={onClear}>
            Clear search
          </Button>
        }
      />
    );
  }
  if (events.length === 0) {
    return (
      <StateMessage
        icon={CalendarXIcon}
        figure="rail"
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
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);

  function changeFilters(next: EventFilters) {
    // Without this, every search would jump back to the top of the page
    setParams(writeFilters(next), { preventScrollReset: true });
  }

  return (
    <Container className="flex flex-col gap-10 pt-6">
      <div className="flex max-w-2xl flex-col gap-4">
        <h1 className="heading-4 md:heading-3">Upcoming events</h1>
        <p className="body-3 text-ink-secondary">
          Every seat is numbered. Pick the ones you want and they are held for 10 minutes while you
          pay.
        </p>
      </div>
      <div className="flex flex-col gap-8">
        <EventSearch filters={filters} onChange={changeFilters} />
        <EventList filters={filters} onClear={() => changeFilters(NO_FILTERS)} />
      </div>
    </Container>
  );
}
