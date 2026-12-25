import { api } from "../../lib/api";
import type { ShareLink, SharedTicket, Ticket, TicketReturn } from "./tickets.types";

/** The signed-in user's tickets: soonest event first, and seat by seat within an event. */
export function fetchTickets(signal: AbortSignal): Promise<Ticket[]> {
  return api("/api/tickets", { auth: true, signal });
}

export function fetchTicket(id: string, signal: AbortSignal): Promise<Ticket> {
  return api(`/api/tickets/${encodeURIComponent(id)}`, { auth: true, signal });
}

export function fetchTicketPdf(id: string): Promise<Blob> {
  return api(`/api/tickets/${encodeURIComponent(id)}/pdf`, { auth: true, isFile: true });
}

/** All of the user's tickets for one event, with a page for each. */
export function fetchEventTicketsPdf(eventId: string): Promise<Blob> {
  return api("/api/tickets/pdf", { query: { eventId }, auth: true, isFile: true });
}

/** Creates a link that gives the ticket away. The one before stops working. */
export function shareTicket(id: string): Promise<ShareLink> {
  return api(`/api/tickets/${encodeURIComponent(id)}/share`, { method: "POST", auth: true });
}

export function stopSharing(id: string): Promise<null> {
  return api(`/api/tickets/${encodeURIComponent(id)}/share`, { method: "DELETE", auth: true });
}

export type ReturnAction = "list" | "withdraw";

const returnPath = (id: string) => `/api/tickets/${encodeURIComponent(id)}/return`;

export function fetchTicketReturn(id: string, signal: AbortSignal): Promise<TicketReturn> {
  return api(returnPath(id), { auth: true, signal });
}

/** Offers the ticket to the waitlist, or takes it back. Doing it twice changes nothing. */
export function changeReturn(id: string, action: ReturnAction): Promise<TicketReturn> {
  return api(returnPath(id), { method: action === "list" ? "POST" : "DELETE", auth: true });
}

/** What a link is for. Works without signing in. */
export function fetchSharedTicket(token: string, signal: AbortSignal): Promise<SharedTicket> {
  return api("/api/ticket-claims/preview", { method: "POST", body: { token }, signal });
}

export function claimTicket(token: string): Promise<{ ticketId: string }> {
  return api("/api/ticket-claims", { method: "POST", body: { token }, auth: true });
}
