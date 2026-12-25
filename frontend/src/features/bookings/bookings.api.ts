import { api } from "../../lib/api";
import type { Booking, Checkout } from "./bookings.types";

/** Holds the seats for 10 minutes. The buyer gets all of them or none. */
export function holdSeats(eventId: string, seatIds: number[]): Promise<Booking> {
  return api(`/api/events/${encodeURIComponent(eventId)}/holds`, {
    method: "POST",
    body: { seatIds },
    auth: true,
  });
}

/** The signed-in user's bookings, newest first. With an event ID, only those for that event. */
export function fetchBookings(
  eventId: string | undefined,
  signal: AbortSignal,
): Promise<Booking[]> {
  return api("/api/bookings", { query: { eventId }, auth: true, signal });
}

export function fetchBooking(id: string, signal: AbortSignal): Promise<Booking> {
  return api(`/api/bookings/${encodeURIComponent(id)}`, { auth: true, signal });
}

/** Gives unpaid seats back, so others can take them at once. */
export function releaseBooking(id: string): Promise<Booking> {
  return api(`/api/bookings/${encodeURIComponent(id)}`, { method: "DELETE", auth: true });
}

/** Makes the server ask the payment provider right away whether this booking was paid. */
export function checkPayment(bookingId: string): Promise<null> {
  return api(`/api/bookings/${encodeURIComponent(bookingId)}/payment/check`, {
    method: "POST",
    auth: true,
  });
}

/**
 * Asks for a checkout page. Sending the same key again returns the same answer, so a repeated
 * click or a retry can never start a second payment.
 */
export function startPayment(bookingId: string, idempotencyKey: string): Promise<Checkout> {
  return api(`/api/bookings/${encodeURIComponent(bookingId)}/payment`, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    auth: true,
  });
}
