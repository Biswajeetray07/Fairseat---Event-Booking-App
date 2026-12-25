import { api } from "../../lib/api";
import type { CheckedInTicket, CheckInProgress, CheckInResult, Scan } from "./check-in.types";

const path = (eventId: string) => `/api/organizer/events/${encodeURIComponent(eventId)}/check-ins`;

export function fetchCheckInProgress(
  eventId: string,
  signal: AbortSignal,
): Promise<CheckInProgress> {
  return api(path(eventId), { auth: true, signal });
}

/** Lets one person in. Sending the same scan again gives the same answer. */
export function checkIn(eventId: string, scan: Scan): Promise<CheckInResult> {
  return api(path(eventId), { method: "POST", body: scan, auth: true });
}

/** After a scan, also lets in everyone else whose ticket is on the same phone. */
export function checkInGroup(eventId: string, checkInId: string): Promise<CheckedInTicket[]> {
  return api(`${path(eventId)}/${checkInId}/group`, { method: "POST", auth: true });
}

/** Takes back a scan with everyone it has let in. Their tickets can be used again. */
export function undoCheckIn(eventId: string, checkInId: string): Promise<CheckInProgress> {
  return api(`${path(eventId)}/${checkInId}`, { method: "DELETE", auth: true });
}
