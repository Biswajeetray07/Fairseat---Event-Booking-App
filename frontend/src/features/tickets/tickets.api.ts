import { api } from "../../lib/api";
import type { Ticket } from "./tickets.types";

/** The signed-in user's tickets: soonest event first, and seat by seat within an event. */
export function fetchTickets(signal: AbortSignal): Promise<Ticket[]> {
  return api("/api/tickets", { auth: true, signal });
}

export function fetchTicket(id: string, signal: AbortSignal): Promise<Ticket> {
  return api(`/api/tickets/${encodeURIComponent(id)}`, { auth: true, signal });
}
