import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchBooking, holdSeats, releaseBooking } from "./bookings.api";

function bookingQuery(id: string) {
  return queryOptions({
    queryKey: ["bookings", id],
    queryFn: ({ signal }) => fetchBooking(id, signal),
  });
}

export function useBooking(id: string) {
  return useQuery(bookingQuery(id));
}

export function useHoldSeats(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seatIds: number[]) => holdSeats(eventId, seatIds),
    // The booking page can then show it without asking the server again
    onSuccess: (booking) => queryClient.setQueryData(bookingQuery(booking.id).queryKey, booking),
  });
}

export function useReleaseBooking(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => releaseBooking(id),
    onSuccess: (booking) => queryClient.setQueryData(bookingQuery(id).queryKey, booking),
  });
}
