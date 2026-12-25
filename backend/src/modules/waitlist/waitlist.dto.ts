import { toReturnOfferDTO, type ReturnOfferDTO } from "../return-offers/return-offers.dto.js";
import type { OpenOfferRecord } from "../return-offers/return-offers.repository.js";
import type { WaitlistEntryRecord } from "./waitlist.repository.js";

/** Where one person stands on the waitlist of an event. */
export interface WaitlistDTO {
  /** MISSED means that they let an offer run out, which costs them their place. */
  status: "NOT_JOINED" | "WAITING" | "LEFT" | "MISSED";
  /** Only set while waiting. */
  peopleAhead: number | null;
  /** A returned ticket that this person can have right now. */
  offer: ReturnOfferDTO | null;
  /** From then on, no tickets are taken back. */
  closesAt: Date;
}

export function toWaitlistDTO(
  entry: WaitlistEntryRecord | null,
  offer: OpenOfferRecord | null,
  closesAt: Date,
  now = new Date(),
): WaitlistDTO {
  if (entry?.status !== "WAITING") {
    return { status: entry?.status ?? "NOT_JOINED", peopleAhead: null, offer: null, closesAt };
  }
  // Counts from the first second, although the job may need a moment to write it down
  if (offer && offer.expiresAt <= now) {
    return { status: "MISSED", peopleAhead: null, offer: null, closesAt };
  }
  return {
    status: "WAITING",
    peopleAhead: entry.peopleAhead,
    offer: offer && toReturnOfferDTO(offer),
    closesAt,
  };
}
