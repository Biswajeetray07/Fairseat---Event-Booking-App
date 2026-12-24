import { api } from "../../lib/api";
import type { Booking } from "./bookings.types";

/** Holds the seats for 10 minutes. The buyer gets all of them or none. */
export function holdSeats(eventId: string, seatIds: number[]): Promise<Booking> {
  return api(`/api/events/${encodeURIComponent(eventId)}/holds`, {
    method: "POST",
    body: { seatIds },
    auth: true,
  });
}

export function fetchBooking(id: string, signal: AbortSignal): Promise<Booking> {
  return api(`/api/bookings/${encodeURIComponent(id)}`, { auth: true, signal });
}

/** Gives unpaid seats back, so others can take them at once. */
export function releaseBooking(id: string): Promise<Booking> {
  return api(`/api/bookings/${encodeURIComponent(id)}`, { method: "DELETE", auth: true });
}
