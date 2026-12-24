import { useInfiniteQuery } from "@tanstack/react-query";
import type { EventFilters } from "./event-filters";
import { fetchUpcomingEvents } from "./events.api";

/** Loads the matching events one page at a time. Each search keeps its own list. */
export function useUpcomingEvents(filters: EventFilters) {
  return useInfiniteQuery({
    queryKey: ["events", "upcoming", filters],
    queryFn: ({ pageParam, signal }) => fetchUpcomingEvents(filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
