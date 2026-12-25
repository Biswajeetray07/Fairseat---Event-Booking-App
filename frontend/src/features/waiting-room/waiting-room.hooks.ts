import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiUrl } from "../../lib/api";
import { RETRY_SAFELY } from "../../lib/retry";
import { hasNewsFor } from "./turn";
import { changeWaitingRoom, fetchWaitingRoom, type WaitingRoomAction } from "./waiting-room.api";
import type { WaitingRoom, WaitingRoomProgress } from "./waiting-room.types";

// Every key starts with "waiting-room", so signing out can remove them all at once.
const waitingRoomKey = (eventId: string) => ["waiting-room", eventId];

/** In case the live stream is not working. */
const SLOW_CHECK_MS = 30_000;
/** Notices when someone comes in or leaves in another tab. */
const TURN_CHECK_MS = 15_000;

function pollInterval(
  room: WaitingRoom | undefined,
  progress: WaitingRoomProgress | null,
  delayMs: number,
): number | false {
  if (!room) return false;
  if (room.status === "WAITING") return hasNewsFor(room, progress) ? delayMs : SLOW_CHECK_MS;
  if (room.expiresAt === null) return false;

  // Also asks right after the turn has ended
  const timeLeft = Date.parse(room.expiresAt) - Date.parse(room.serverTime);
  return Math.min(TURN_CHECK_MS, Math.max(timeLeft, 0) + 500);
}

interface UseWaitingRoomOptions {
  enabled: boolean;
  /** With this, the user hears about their place and their turn within about 3 seconds. */
  progress?: WaitingRoomProgress | null;
}

/** Where the signed-in user stands. It keeps itself up to date. */
export function useWaitingRoom(
  eventId: string,
  { enabled, progress = null }: UseWaitingRoomOptions,
) {
  // Everyone hears the news in the same moment. A different wait for each person spreads out
  // the questions to the server.
  const [delayMs] = useState(() => 500 + Math.random() * 2_000);

  return useQuery({
    queryKey: waitingRoomKey(eventId),
    queryFn: ({ signal }) => fetchWaitingRoom(eventId, signal),
    enabled,
    staleTime: 0,
    refetchInterval: (query) => pollInterval(query.state.data, progress, delayMs),
    // People wait in another tab, and the title of this one has to say when it is their turn
    refetchIntervalInBackground: true,
  });
}

/** Joins, comes in or leaves. */
export function useChangeWaitingRoom(eventId: string) {
  const queryClient = useQueryClient();
  const queryKey = waitingRoomKey(eventId);

  return useMutation({
    ...RETRY_SAFELY,
    mutationFn: (action: WaitingRoomAction) => changeWaitingRoom(eventId, action),
    // An older answer that is still on its way must not replace the new one
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (room) => queryClient.setQueryData(queryKey, room),
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
}

/** How the line moves, live. Null until the first message has arrived. */
export function useWaitingRoomProgress(
  eventId: string,
  enabled: boolean,
): WaitingRoomProgress | null {
  const [progress, setProgress] = useState<WaitingRoomProgress | null>(null);

  useEffect(() => {
    if (!enabled) return;

    // The browser reconnects by itself, and the server then sends the latest news again
    const source = new EventSource(
      apiUrl(`/api/events/${encodeURIComponent(eventId)}/waiting-room/stream`),
    );
    source.addEventListener("progress", (message) => {
      setProgress(JSON.parse(message.data) as WaitingRoomProgress);
    });
    return () => source.close();
  }, [eventId, enabled]);

  return progress;
}
