import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { RETRY_SAFELY } from "../../lib/retry";
import {
  checkPayment,
  fetchBooking,
  fetchBookings,
  holdSeats,
  releaseBooking,
  startPayment,
} from "./bookings.api";
import type { Booking } from "./bookings.types";

// Every key starts with "bookings", so signing out can remove them all at once.
const LISTS = ["bookings", "list"];

export function bookingQuery(id: string) {
  return queryOptions({
    queryKey: ["bookings", id],
    queryFn: ({ signal }) => fetchBooking(id, signal),
  });
}

/**
 * How often to ask the server again, in milliseconds. A payment is confirmed between the payment
 * provider and our server, so the page has to keep asking until that has happened.
 */
function pollInterval(booking: Booking | undefined, hasJustPaid: boolean): number | false {
  const payment = booking?.payment;
  if (!payment) return false;

  const isUndecided = payment.status === "CREATED" || payment.status === "PENDING";
  if (isUndecided) return hasJustPaid ? 2_000 : 10_000;
  const refunds = [payment.refund, ...booking.seats.map((seat) => seat.refund)];
  return refunds.some((refund) => refund && refund.status !== "SUCCEEDED") ? 5_000 : false;
}

/** `hasJustPaid` is true if the payment page has sent the buyer back after paying. */
export function useBooking(id: string, hasJustPaid: boolean) {
  return useQuery({
    ...bookingQuery(id),
    refetchInterval: (query) => pollInterval(query.state.data, hasJustPaid),
  });
}

/**
 * Does not wait for the provider's message when the buyer comes back from paying. If this fails,
 * nothing is lost: the message or a job on the server confirms the payment a little later.
 */
export function useCheckPayment(id: string, hasJustPaid: boolean): void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    // A payment that was confirmed before is not confirmed again
    ...RETRY_SAFELY,
    mutationFn: () => checkPayment(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: bookingQuery(id).queryKey }),
  });

  useEffect(() => {
    if (hasJustPaid) mutate();
  }, [hasJustPaid, mutate]);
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
    // Asking for the same seats again returns the same booking
    ...RETRY_SAFELY,
    mutationFn: (seatIds: number[]) => holdSeats(eventId, seatIds),
    onSuccess: (booking) => {
      // The booking page can then show it without asking the server again
      queryClient.setQueryData(bookingQuery(booking.id).queryKey, booking);
    },
    // Someone else may think it is still their turn, while the server knows better
    onError: () => queryClient.invalidateQueries({ queryKey: ["waiting-room", eventId] }),
    // Also after an error, because the seats may be held even if the answer never arrived
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: LISTS });
    },
  });
}

export function useReleaseBooking(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // Releasing a booking that was already released changes nothing
    ...RETRY_SAFELY,
    mutationFn: () => releaseBooking(id),
    onSuccess: (booking) => {
      queryClient.setQueryData(bookingQuery(id).queryKey, booking);
      void queryClient.invalidateQueries({ queryKey: LISTS });
      // It may have been a ticket that was offered to them
      void queryClient.invalidateQueries({ queryKey: ["waitlist", booking.event.id] });
    },
  });
}

/** Gets the address of the payment page for a booking. */
export function useStartPayment(bookingId: string) {
  const queryClient = useQueryClient();
  // One key for as long as this page is open, so asking twice cannot start a second payment
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const payment = useMutation({
    ...RETRY_SAFELY,
    mutationFn: () => startPayment(bookingId, idempotencyKey),
  });

  // The browser's Back button can bring this page back exactly as it was left, with its button
  // still saying that the payment page is opening
  const { reset } = payment;
  useEffect(() => {
    function onPageShow({ persisted }: PageTransitionEvent): void {
      if (!persisted) return;
      reset();
      void queryClient.invalidateQueries({ queryKey: bookingQuery(bookingId).queryKey });
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [bookingId, queryClient, reset]);

  return payment;
}
