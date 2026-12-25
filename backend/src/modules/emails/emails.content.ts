import { env } from "../../config/env.js";
import type { EmailKind } from "../../generated/prisma/client.js";
import type { EmailContent } from "../../service/email/email.service.js";
import { passwordChangedEmail } from "../../templates/email/password-changed.template.js";
import { paymentRefundedEmail } from "../../templates/email/payment-refunded.template.js";
import { ticketOfferEmail } from "../../templates/email/ticket-offer.template.js";
import { ticketSoldEmail } from "../../templates/email/ticket-sold.template.js";
import { paymentsRepository } from "../payments/payments.repository.js";
import { returnOffersRepository } from "../return-offers/return-offers.repository.js";
import { userRepository } from "../user/user.repository.js";

export interface PreparedEmail {
  to: string;
  content: EmailContent;
}

const MINUTE_MS = 60 * 1000;
const FALLBACK_NAME = "there";

const pageUrl = (path: string) => new URL(path, env.CORS_ORIGIN).href;

const describeSeat = (seat: { section: string; rowLabel: string; number: number }) =>
  `${seat.section}, row ${seat.rowLabel}, seat ${seat.number}`;

/**
 * Writes the email with what the database says right now, and not when it was saved. An email that
 * was delayed is then still correct. Null if there is no reason to send it any more.
 */
export async function prepareEmail(
  kind: EmailKind,
  subjectId: string,
): Promise<PreparedEmail | null> {
  switch (kind) {
    case "TICKET_OFFER":
      return prepareOffer(subjectId);
    case "PASSWORD_CHANGED":
      return preparePasswordChange(subjectId);
    case "TICKET_SOLD":
    case "PAYMENT_REFUNDED":
      return prepareRefund(subjectId);
  }
}

async function preparePasswordChange(subjectId: string): Promise<PreparedEmail | null> {
  const [userId] = subjectId.split(":");
  const user = await userRepository.findById(userId);
  if (!user) return null;
  return {
    to: user.email,
    content: passwordChangedEmail(user.name || FALLBACK_NAME, pageUrl("/forgot-password")),
  };
}

async function prepareOffer(offerId: string): Promise<PreparedEmail | null> {
  const offer = await returnOffersRepository.findForEmail(offerId);
  if (offer?.status !== "OFFERED") return null;

  // Nobody is written to in the last minute of their offer
  const minutesLeft = Math.floor((offer.expiresAt.getTime() - Date.now()) / MINUTE_MS);
  if (minutesLeft < 1) return null;

  const { user, event } = offer.entry;
  const { price, seat } = offer.ticketReturn.ticket.bookingSeat;
  return {
    to: user.email,
    content: ticketOfferEmail({
      name: user.name || FALLBACK_NAME,
      eventTitle: event.title,
      // The page then asks them to sign in, because it only shows the offer to them
      eventUrl: pageUrl(`/events/${event.id}?offer=waiting`),
      seat: describeSeat(seat),
      price,
      currency: seat.tier.currency,
      minutesLeft,
    }),
  };
}

/** For both kinds of refund: of one returned ticket, or of a payment that came too late. */
async function prepareRefund(refundId: string): Promise<PreparedEmail | null> {
  const refund = await paymentsRepository.findRefundForEmail(refundId);
  if (!refund) return null;

  const { user, event, id: bookingId } = refund.payment.booking;
  // The buyers of the rush demo are made up
  if (event.isDemo) return null;

  const common = {
    name: user.name || FALLBACK_NAME,
    eventTitle: event.title,
    bookingUrl: pageUrl(`/bookings/${bookingId}`),
  };
  if (refund.reason !== "TICKET_RETURNED") {
    return { to: user.email, content: paymentRefundedEmail({ ...common, reason: refund.reason }) };
  }
  if (!refund.ticket) return null;
  return {
    to: user.email,
    content: ticketSoldEmail({
      ...common,
      seat: describeSeat(refund.ticket.bookingSeat.seat),
      refund: refund.amount,
      currency: refund.payment.currency,
    }),
  };
}
