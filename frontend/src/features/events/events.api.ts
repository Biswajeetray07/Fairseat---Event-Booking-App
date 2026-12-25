import { api } from "../../lib/api";
import type { EventFilters } from "./event-filters";
import type { EventDetail, EventPage } from "./events.types";

const PAGE_SIZE = 12;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Rounded up to a full hour, so everyone who picks "Next 7 days" asks for exactly the same list.
 * The server can then answer from its cache.
 */
function endOfDays(days: number): string {
  const end = Date.now() + days * 24 * HOUR_MS;
  return new Date(Math.ceil(end / HOUR_MS) * HOUR_MS).toISOString();
}

/** Upcoming events, soonest first. Pass the last page's nextCursor to get the one after it. */
export function fetchUpcomingEvents(
  { search, category, withinDays }: EventFilters,
  cursor: string | null,
  signal: AbortSignal,
): Promise<EventPage> {
  return api<EventPage>("/api/events", {
    query: {
      q: search || undefined,
      category: category ?? undefined,
      before: withinDays ? endOfDays(withinDays) : undefined,
      cursor: cursor ?? undefined,
      limit: PAGE_SIZE,
    },
    signal,
  });
}

/** Answers 404 for an event that does not exist or is not published yet. */
export function fetchEvent(id: string, signal: AbortSignal): Promise<EventDetail> {
  return api<EventDetail>(`/api/events/${encodeURIComponent(id)}`, { signal });
}
