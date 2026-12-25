import type { WaitlistEntryRecord } from "./waitlist.repository.js";

/** Where one person stands on the waitlist of an event. */
export interface WaitlistDTO {
  status: "NOT_JOINED" | "WAITING" | "LEFT";
  /** Only set while waiting. */
  peopleAhead: number | null;
  /** From then on, no tickets are taken back. */
  closesAt: Date;
}

export function toWaitlistDTO(entry: WaitlistEntryRecord | null, closesAt: Date): WaitlistDTO {
  return {
    status: entry?.status ?? "NOT_JOINED",
    peopleAhead: entry?.status === "WAITING" ? entry.peopleAhead : null,
    closesAt,
  };
}
