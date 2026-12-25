import { api } from "../../lib/api";
import type { Booking } from "../bookings/bookings.types";
import type { WaitlistPlace } from "./waitlist.types";

export type WaitlistAction = "join" | "leave";

const path = (eventId: string) => `/api/events/${encodeURIComponent(eventId)}/waitlist`;

export function fetchWaitlistPlace(eventId: string, signal: AbortSignal): Promise<WaitlistPlace> {
  return api(path(eventId), { auth: true, signal });
}

/** Creates the booking to pay for. Asking again returns the same one. */
export function buyOffer(offerId: string): Promise<Booking> {
  return api(`/api/return-offers/${encodeURIComponent(offerId)}/booking`, {
    method: "POST",
    auth: true,
  });
}

/** Lets the ticket go to the next person. Doing it twice changes nothing. */
export function declineOffer(offerId: string): Promise<null> {
  return api(`/api/return-offers/${encodeURIComponent(offerId)}`, {
    method: "DELETE",
    auth: true,
  });
}

/** Doing either of these twice has the same result as doing it once. */
export function changeWaitlist(eventId: string, action: WaitlistAction): Promise<WaitlistPlace> {
  return api(path(eventId), { method: action === "join" ? "POST" : "DELETE", auth: true });
}
