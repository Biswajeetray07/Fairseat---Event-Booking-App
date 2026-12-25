import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { repeat } from "../../lib/repeat.js";
import { emailService } from "../../service/email/email.service.js";
import { EMAIL_BATCH_SIZE } from "./return-offers.constants.js";
import { returnOffersRepository, type OfferEmailRecord } from "./return-offers.repository.js";
import { returnOffersService } from "./return-offers.service.js";

const INTERVAL_MS = 5_000;

/** Tells people that a ticket is waiting for them. An email that fails is tried again. */
export async function sendOfferEmails(): Promise<void> {
  let claimed: OfferEmailRecord[];
  do {
    claimed = await returnOffersRepository.claimEmails();
    await Promise.all(claimed.map(sendOfferEmail));
  } while (claimed.length === EMAIL_BATCH_SIZE);
}

async function sendOfferEmail({
  id,
  expiresAt,
  entry,
  ticketReturn,
}: OfferEmailRecord): Promise<void> {
  const { user, event } = entry;
  const { price, seat } = ticketReturn.ticket.bookingSeat;
  try {
    await emailService.sendTicketOffer(user.email, {
      name: user.name || "there",
      eventTitle: event.title,
      eventUrl: new URL(`/events/${event.id}`, env.CORS_ORIGIN).href,
      seat: `${seat.section}, row ${seat.rowLabel}, seat ${seat.number}`,
      price,
      currency: seat.tier.currency,
      minutesLeft: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 60_000)),
    });
    // If we crash right before this, the person gets the same email twice
    await returnOffersRepository.markEmailed(id);
  } catch (err) {
    // The full error can contain the address
    const { name, code } = err as { name?: string; code?: string };
    logger.error({ offerId: id, error: { name, code } }, "Could not send an offer by email");
  }
}

/** Runs both jobs now and then every 5 seconds. Returns a function that stops them. */
export function startReturnOffers(): () => void {
  const stops = [
    repeat("return offers", INTERVAL_MS, () => returnOffersService.handOut()),
    // On its own, so a slow mail server does not hold up the tickets
    repeat("offer emails", INTERVAL_MS, sendOfferEmails),
  ];
  return () => stops.forEach((stop) => stop());
}
