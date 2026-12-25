import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RETRY_SAFELY } from "../../lib/retry";
import { changeWaitlist, fetchWaitlistPlace, type WaitlistAction } from "./waitlist.api";

// Every key starts with "waitlist", so signing out can remove them all at once.
const waitlistKey = (eventId: string) => ["waitlist", eventId];

/** People leave now and then, which moves everyone behind them up. */
const PLACE_REFRESH_MS = 30_000;

export function useWaitlistPlace(eventId: string, enabled: boolean) {
  return useQuery({
    queryKey: waitlistKey(eventId),
    queryFn: ({ signal }) => fetchWaitlistPlace(eventId, signal),
    enabled,
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.status === "WAITING" ? PLACE_REFRESH_MS : false),
  });
}

/** Joins or leaves. */
export function useChangeWaitlist(eventId: string) {
  const queryClient = useQueryClient();
  const queryKey = waitlistKey(eventId);

  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (action: WaitlistAction) => changeWaitlist(eventId, action),
    // An older answer that is still on its way must not replace the new one
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (place) => queryClient.setQueryData(queryKey, place),
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
}
