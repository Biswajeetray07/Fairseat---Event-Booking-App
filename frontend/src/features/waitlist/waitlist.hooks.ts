import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RETRY_SAFELY } from "../../lib/retry";
import { bookingQuery } from "../bookings/bookings.hooks";
import {
  buyOffer,
  changeWaitlist,
  declineOffer,
  fetchWaitlistPlace,
  type WaitlistAction,
} from "./waitlist.api";

// Every key starts with "waitlist", so signing out can remove them all at once.
const waitlistKey = (eventId: string) => ["waitlist", eventId];

/** An offer lasts 10 minutes, so hearing about it a few seconds late does no harm. */
const PLACE_REFRESH_MS = 15_000;
/** While there is an offer, to notice soon that it has ended or was declined in another tab. */
const OFFER_REFRESH_MS = 5_000;

export function useWaitlistPlace(eventId: string, enabled: boolean) {
  return useQuery({
    queryKey: waitlistKey(eventId),
    queryFn: ({ signal }) => fetchWaitlistPlace(eventId, signal),
    enabled,
    staleTime: 0,
    refetchInterval: ({ state: { data } }) => {
      if (data?.status !== "WAITING") return false;
      return data.offer ? OFFER_REFRESH_MS : PLACE_REFRESH_MS;
    },
  });
}

export function useBuyOffer(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: buyOffer,
    onSuccess: (booking) => {
      // The booking page can then show it without asking the server again
      queryClient.setQueryData(bookingQuery(booking.id).queryKey, booking);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: waitlistKey(eventId) });
      void queryClient.invalidateQueries({ queryKey: ["bookings", "list"] });
    },
  });
}

export function useDeclineOffer(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: declineOffer,
    // Also after an error, because the offer may have run out in the meantime
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: waitlistKey(eventId) });
      void queryClient.invalidateQueries({ queryKey: ["bookings"] });
    },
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
