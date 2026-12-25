import { api } from "../../lib/api";
import type { CheckedInTicket, CheckInProgress, Scan } from "./check-in.types";

const path = (eventId: string) => `/api/organizer/events/${encodeURIComponent(eventId)}/check-ins`;

export function fetchCheckInProgress(
  eventId: string,
  signal: AbortSignal,
): Promise<CheckInProgress> {
  return api(path(eventId), { auth: true, signal });
}

/** Lets one person in. Sending the same scan again gives the same answer. */
export function checkIn(eventId: string, scan: Scan): Promise<CheckedInTicket> {
  return api(path(eventId), { method: "POST", body: scan, auth: true });
}
