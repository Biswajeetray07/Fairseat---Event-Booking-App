import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../lib/api";
import { RETRY_SAFELY } from "../../lib/retry";
import {
  changeReturn,
  claimTicket,
  fetchEventTicketsPdf,
  fetchSharedTicket,
  fetchTicket,
  fetchTicketPdf,
  fetchTicketReturn,
  fetchTickets,
  shareTicket,
  stopSharing,
  type ReturnAction,
} from "./tickets.api";

// Every key starts with "tickets", so signing out can remove them all at once.

/** How often a ticket is loaded again while a friend can claim it or someone can buy it. */
const SHARED_REFRESH_MS = 10_000;

/** How often a ticket on offer is checked, to see if someone is deciding about it. */
const RETURN_REFRESH_MS = 10_000;

export function useTickets() {
  return useQuery({
    queryKey: ["tickets", "list"],
    queryFn: ({ signal }) => fetchTickets(signal),
    // Asked for again on every visit, so tickets from a payment a moment ago are there
    staleTime: 0,
  });
}

export function useTicket(id: string) {
  return useQuery({
    queryKey: ["tickets", id],
    queryFn: ({ signal }) => fetchTicket(id, signal),
    // Its QR code stops working once someone has it. The answer is a 404 from then on.
    refetchInterval: ({ state: { data, error } }) => {
      const isGone = error instanceof ApiError && error.status === 404;
      return (data?.share || data?.isListed) && !isGone ? SHARED_REFRESH_MS : false;
    },
  });
}

/** Loaded again for every click, because an older file could have a code that stopped working. */
export function useTicketPdf(id: string) {
  return useMutation({ ...RETRY_SAFELY, mutationFn: () => fetchTicketPdf(id) });
}

export function useEventTicketsPdf(eventId: string) {
  return useMutation({ ...RETRY_SAFELY, mutationFn: () => fetchEventTicketsPdf(eventId) });
}

export function useShareTicket(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: () => shareTicket(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tickets"] }),
  });
}

export function useStopSharing(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: () => stopSharing(id),
    // Also after an error, because a friend may have claimed it in the meantime
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["tickets"] }),
  });
}

/** Whether the owner can return this ticket, and how many people are waiting for one. */
export function useTicketReturn(id: string) {
  return useQuery({
    queryKey: ["tickets", id, "return"],
    queryFn: ({ signal }) => fetchTicketReturn(id, signal),
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.status === "LISTED" ? RETURN_REFRESH_MS : false),
  });
}

export function useChangeReturn(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (action: ReturnAction) => changeReturn(id, action),
    // Also after an error, because the ticket may have changed in another tab
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["tickets"] }),
  });
}

export function useSharedTicket(token: string) {
  return useQuery({
    queryKey: ["shared-ticket", token],
    queryFn: ({ signal }) => fetchSharedTicket(token, signal),
  });
}

export function useClaimTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: claimTicket,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tickets"] }),
  });
}
