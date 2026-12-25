import { api } from "../../lib/api";
import type { WaitingRoom } from "./waiting-room.types";

export type WaitingRoomAction = "join" | "enter" | "leave";

const path = (eventId: string) => `/api/events/${encodeURIComponent(eventId)}/waiting-room`;

export function fetchWaitingRoom(eventId: string, signal: AbortSignal): Promise<WaitingRoom> {
  return api(path(eventId), { auth: true, signal });
}

/** Doing any of these twice has the same result as doing it once. */
export function changeWaitingRoom(
  eventId: string,
  action: WaitingRoomAction,
): Promise<WaitingRoom> {
  switch (action) {
    case "join":
      return api(path(eventId), { method: "POST", auth: true });
    case "enter":
      return api(`${path(eventId)}/enter`, { method: "POST", auth: true });
    case "leave":
      return api(path(eventId), { method: "DELETE", auth: true });
  }
}
