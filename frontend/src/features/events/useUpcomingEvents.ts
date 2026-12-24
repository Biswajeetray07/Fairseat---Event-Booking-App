import { useInfiniteQuery } from "@tanstack/react-query";
import { fetchUpcomingEvents } from "./events.api";

/** Loads the events one page at a time. */
export function useUpcomingEvents() {
  return useInfiniteQuery({
    queryKey: ["events", "upcoming"],
    queryFn: ({ pageParam, signal }) => fetchUpcomingEvents(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
