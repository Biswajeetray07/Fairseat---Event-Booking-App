import { api } from "../../lib/api";
import type { WaitlistPlace } from "./waitlist.types";

export type WaitlistAction = "join" | "leave";

const path = (eventId: string) => `/api/events/${encodeURIComponent(eventId)}/waitlist`;

export function fetchWaitlistPlace(eventId: string, signal: AbortSignal): Promise<WaitlistPlace> {
  return api(path(eventId), { auth: true, signal });
}

/** Doing either of these twice has the same result as doing it once. */
export function changeWaitlist(eventId: string, action: WaitlistAction): Promise<WaitlistPlace> {
  return api(path(eventId), { method: action === "join" ? "POST" : "DELETE", auth: true });
}
