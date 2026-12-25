import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  createEvent,
  deleteDraft,
  fetchEventStats,
  fetchOwnEvent,
  fetchOwnEvents,
  publishEvent,
  removePoster,
  setSalesPaused,
  setWaitingRoom,
  updateEvent,
  uploadPoster,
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

/** The same, for a change that buyers can see as well. */
function rememberPublicChange(queryClient: QueryClient, event: OwnEventDetail): void {
  rememberEvent(queryClient, event);
  void queryClient.invalidateQueries({ queryKey: ["events"] });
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
    onSuccess: (event) => rememberPublicChange(queryClient, event),
  });
}

/** The page of the draft should move on afterwards, because there is nothing left to show. */
export function useDeleteDraft(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => deleteDraft(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LIST }),
  });
}

export function useSetSalesPaused(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (paused: boolean) => setSalesPaused(id, paused),
    onSuccess: (event) => rememberPublicChange(queryClient, event),
  });
}

export function useSetWaitingRoom(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => setWaitingRoom(id, enabled),
    onSuccess: (event) => rememberPublicChange(queryClient, event),
  });
}

export function useUploadPoster(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadPoster(id, file),
    onSuccess: (event) => rememberPublicChange(queryClient, event),
  });
}

export function useRemovePoster(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => removePoster(id),
    onSuccess: (event) => rememberPublicChange(queryClient, event),
  });
}
