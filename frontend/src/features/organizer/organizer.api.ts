import { api } from "../../lib/api";
import type { EventInput, EventStats, OwnEvent, OwnEventDetail } from "./organizer.types";

const path = (id: string) => `/api/organizer/events/${encodeURIComponent(id)}`;

/** The organizer's own events, drafts included, newest first. */
export function fetchOwnEvents(signal: AbortSignal): Promise<OwnEvent[]> {
  return api("/api/organizer/events", { auth: true, signal });
}

export function fetchOwnEvent(id: string, signal: AbortSignal): Promise<OwnEventDetail> {
  return api(path(id), { auth: true, signal });
}

export function fetchEventStats(id: string, signal: AbortSignal): Promise<EventStats> {
  return api(`${path(id)}/stats`, { auth: true, signal });
}

/** Creates a draft with all its seats. */
export function createEvent(input: EventInput): Promise<OwnEventDetail> {
  return api("/api/organizer/events", { method: "POST", body: input, auth: true });
}

/** Changes a draft. A new layout replaces every seat. */
export function updateEvent(id: string, input: EventInput): Promise<OwnEventDetail> {
  return api(path(id), { method: "PATCH", body: input, auth: true });
}

/** Makes the event public. It cannot be changed afterwards. */
export function publishEvent(id: string): Promise<OwnEventDetail> {
  return api(`${path(id)}/publish`, { method: "POST", auth: true });
}
