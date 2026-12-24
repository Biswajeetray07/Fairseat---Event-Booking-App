import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  createEvent,
  fetchEventStats,
  fetchOwnEvent,
  fetchOwnEvents,
  publishEvent,
  updateEvent,
} from "./organizer.api";
import type { EventInput, OwnEventDetail } from "./organizer.types";

// Every key starts with "organizer", so signing out can remove them all at once.
const LIST = ["organizer", "events", "list"];
const eventKey = (id: string) => ["organizer", "events", id];

const STATS_REFRESH_MS = 10_000;

/** Puts a saved event into the cache, and makes the lists that show it load again. */
function rememberEvent(queryClient: QueryClient, event: OwnEventDetail): void {
  queryClient.setQueryData(eventKey(event.id), event);
  void queryClient.invalidateQueries({ queryKey: LIST });
}

export function useOwnEvents() {
  return useQuery({ queryKey: LIST, queryFn: ({ signal }) => fetchOwnEvents(signal) });
}

export function useOwnEvent(id: string) {
  return useQuery({
    queryKey: eventKey(id),
    queryFn: ({ signal }): Promise<OwnEventDetail> => fetchOwnEvent(id, signal),
  });
}

/** Asks again every 10 seconds, so the numbers follow a sale as it happens. */
export function useEventStats(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...eventKey(id), "stats"],
    queryFn: ({ signal }) => fetchEventStats(id, signal),
    refetchInterval: STATS_REFRESH_MS,
    enabled,
  });
}

export function useCreateEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createEvent,
    onSuccess: (event) => rememberEvent(queryClient, event),
  });
}

export function useUpdateEvent(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: EventInput) => updateEvent(id, input),
    onSuccess: (event) => rememberEvent(queryClient, event),
  });
}

export function usePublishEvent(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => publishEvent(id),
    onSuccess: (event) => {
      rememberEvent(queryClient, event);
      // The public list of events has one more entry now
      void queryClient.invalidateQueries({ queryKey: ["events"] });
    },
  });
}
