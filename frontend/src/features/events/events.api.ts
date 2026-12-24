import { api } from "../../lib/api";
import type { EventPage } from "./events.types";

const PAGE_SIZE = 12;

/** Upcoming events, soonest first. Pass the last page's nextCursor to get the one after it. */
export function fetchUpcomingEvents(
  cursor: string | null,
  signal: AbortSignal,
): Promise<EventPage> {
  return api<EventPage>("/api/events", {
    query: { cursor: cursor ?? undefined, limit: PAGE_SIZE },
    signal,
  });
}
