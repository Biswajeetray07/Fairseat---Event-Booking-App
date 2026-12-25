import { useQuery } from "@tanstack/react-query";
import { fetchEvent } from "./events.api";
import type { EventDetail } from "./events.types";

/** While sales are paused, to notice when they go on. */
const PAUSED_REFRESH_MS = 30_000;

/** `refreshMs` is for pages that people keep open for a long time. */
export function useEvent(id: string, refreshMs?: number) {
  return useQuery({
    queryKey: ["events", id],
    queryFn: ({ signal }): Promise<EventDetail> => fetchEvent(id, signal),
    refetchInterval: ({ state }) =>
      state.data?.salesPaused ? PAUSED_REFRESH_MS : (refreshMs ?? false),
  });
}
