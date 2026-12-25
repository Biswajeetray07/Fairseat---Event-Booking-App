import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RETRY_SAFELY } from "../../lib/retry";
import { checkIn, checkInGroup, fetchCheckInProgress, undoCheckIn } from "./check-in.api";
import type { Scan } from "./check-in.types";

// Starts with "organizer", so signing out removes it together with the rest.
const progressKey = (eventId: string) => ["organizer", "events", eventId, "check-ins"];

/** Other doors let people in as well. */
const PROGRESS_REFRESH_MS = 5_000;

export function useCheckInProgress(eventId: string) {
  return useQuery({
    queryKey: progressKey(eventId),
    queryFn: ({ signal }) => fetchCheckInProgress(eventId, signal),
    staleTime: 0,
    refetchInterval: PROGRESS_REFRESH_MS,
  });
}

export function useCheckIn(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (scan: Scan) => checkIn(eventId, scan),
    onSettled: () => {
      // Not awaited, because the person at the door is waiting for the answer
      void queryClient.invalidateQueries({ queryKey: progressKey(eventId) });
    },
  });
}

export function useCheckInGroup(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (checkInId: string) => checkInGroup(eventId, checkInId),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: progressKey(eventId) });
    },
  });
}

export function useUndoCheckIn(eventId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (checkInId: string) => undoCheckIn(eventId, checkInId),
    onSuccess: (progress) => queryClient.setQueryData(progressKey(eventId), progress),
  });
}
