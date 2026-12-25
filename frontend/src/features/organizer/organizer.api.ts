import { api, ApiError } from "../../lib/api";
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

/** Only works for a draft. */
export function deleteDraft(id: string): Promise<null> {
  return api(path(id), { method: "DELETE", auth: true });
}

/** Stops new sales of a published event, or lets them go on. */
export function setSalesPaused(id: string, paused: boolean): Promise<OwnEventDetail> {
  return api(`${path(id)}/sales`, { method: "PUT", body: { paused }, auth: true });
}

/** Works until ticket sales open. */
export function setWaitingRoom(id: string, enabled: boolean): Promise<OwnEventDetail> {
  return api(`${path(id)}/waiting-room`, { method: "PUT", body: { enabled }, auth: true });
}

interface PosterUpload {
  /** A link that accepts this one file for a few minutes. */
  uploadUrl: string;
  key: string;
}

/**
 * Sends a poster in three steps: ask the API for an upload link, send the file straight to
 * file storage, then tell the API to check the file and attach it to the event.
 */
export async function uploadPoster(id: string, file: File): Promise<OwnEventDetail> {
  const upload = await api<PosterUpload>(`${path(id)}/poster/upload`, {
    method: "POST",
    body: { contentType: file.type, size: file.size },
    auth: true,
  });

  let stored: Response;
  try {
    stored = await fetch(upload.uploadUrl, {
      method: "PUT",
      // The type and size must be the ones the link was made for, or storage refuses the file.
      // The browser sends the size by itself.
      headers: { "Content-Type": file.type },
      body: file,
    });
  } catch {
    throw new ApiError("The picture could not be sent. Check your connection and try again.", 0);
  }
  if (!stored.ok) {
    throw new ApiError("File storage did not accept the picture. Please try again.", stored.status);
  }

  return api(`${path(id)}/poster`, { method: "PUT", body: { key: upload.key }, auth: true });
}

export function removePoster(id: string): Promise<OwnEventDetail> {
  return api(`${path(id)}/poster`, { method: "DELETE", auth: true });
}
