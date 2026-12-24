import { useQuery } from "@tanstack/react-query";
import { fetchTicket, fetchTickets } from "./tickets.api";

// Every key starts with "tickets", so signing out can remove them all at once.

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
  });
}
