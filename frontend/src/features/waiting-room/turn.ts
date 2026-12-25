import type { WaitingRoom, WaitingRoomProgress, WaitingRoomStatus } from "./waiting-room.types";

/** The status right now. A turn ends by itself, a moment before the server tells us. */
export function statusAt(room: WaitingRoom, serverNow: number): WaitingRoomStatus {
  const isOver = room.expiresAt !== null && Date.parse(room.expiresAt) <= serverNow;
  if (!isOver) return room.status;
  return room.status === "INVITED" ? "MISSED_TURN" : "TIME_OVER";
}

/** The live number if we have it. The line only moves forward, so the lower one is newer. */
export function peopleAhead(
  room: WaitingRoom,
  progress: WaitingRoomProgress | null,
): number | null {
  if (room.place === null || room.peopleAhead === null) return null;
  if (!progress || progress.nextPlace === null) return room.peopleAhead;
  return Math.min(room.peopleAhead, Math.max(0, room.place - progress.nextPlace));
}

/** True if the server probably has a new place or a turn for this person. */
export function hasNewsFor(room: WaitingRoom, progress: WaitingRoomProgress | null): boolean {
  if (!progress || progress.seats === "SOLD_OUT") return false;
  if (room.place === null) return progress.lastPlace !== null;
  return progress.nextPlace === null || progress.nextPlace > room.place;
}
