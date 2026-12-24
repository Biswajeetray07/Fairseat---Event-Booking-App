import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../lib/api";
import {
  fetchBooking,
  fetchBookings,
  holdSeats,
  releaseBooking,
  startPayment,
} from "./bookings.api";
import type { Booking } from "./bookings.types";

// Every key starts with "bookings", so signing out can remove them all at once.
const LISTS = ["bookings", "list"];

function bookingQuery(id: string) {
  return queryOptions({
    queryKey: ["bookings", id],
    queryFn: ({ signal }) => fetchBooking(id, signal),
  });
}

/**
 * How often to ask the server again, in milliseconds. A payment is confirmed by a message from
 * the payment provider to our server, so the page has to keep asking until that has happened.
 */
function pollInterval(booking: Booking | undefined, isWaitingForPayment: boolean): number | false {
  const payment = booking?.payment;
  if (!payment) return false;

  const isUndecided = payment.status === "CREATED" || payment.status === "PENDING";
  if (isUndecided) return isWaitingForPayment ? 2_000 : 10_000;
  if (payment.refund && payment.refund.status !== "SUCCEEDED") return 5_000;
  return false;
}

/** `isWaitingForPayment` is true once the buyer has been to the payment page. */
export function useBooking(id: string, isWaitingForPayment: boolean) {
  return useQuery({
    ...bookingQuery(id),
    refetchInterval: (query) => pollInterval(query.state.data, isWaitingForPayment),
  });
}

/** The user's own bookings. Give an event ID to get only the ones for that event. */
export function useBookings({ eventId, enabled = true }: { eventId?: string; enabled?: boolean }) {
  return useQuery({
    queryKey: [...LISTS, { eventId }],
    queryFn: ({ signal }) => fetchBookings(eventId, signal),
    enabled,
  });
}

export function useHoldSeats(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seatIds: number[]) => holdSeats(eventId, seatIds),
    onSuccess: (booking) => {
      // The booking page can then show it without asking the server again
      queryClient.setQueryData(bookingQuery(booking.id).queryKey, booking);
      void queryClient.invalidateQueries({ queryKey: LISTS });
    },
  });
}

export function useReleaseBooking(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => releaseBooking(id),
    onSuccess: (booking) => {
      queryClient.setQueryData(bookingQuery(id).queryKey, booking);
      void queryClient.invalidateQueries({ queryKey: LISTS });
    },
  });
}

/** Gets the address of the payment page for a booking. */
export function useStartPayment(bookingId: string) {
  // One key for as long as this page is open, so pressing the button twice is harmless
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  return useMutation({
    mutationFn: () => startPayment(bookingId, idempotencyKey),
    // The server says this when the first of two identical requests is still running
    retry: (failureCount, error) =>
      error instanceof ApiError && error.code === "REQUEST_IN_PROGRESS" && failureCount < 3,
    retryDelay: 1_000,
  });
}
