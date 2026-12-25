import type { RefundReason } from "../../generated/prisma/client.js";
import { noticeEmailBody } from "./notice.template.js";

/** Why a payment did not lead to tickets. A returned ticket has an email of its own. */
export type LostPaymentReason = Exclude<RefundReason, "TICKET_RETURNED">;

export interface PaymentRefundedEmail {
  name: string;
  eventTitle: string;
  bookingUrl: string;
  reason: LostPaymentReason;
}

const REASONS: Record<LostPaymentReason, string> = {
  SEATS_LOST:
    "Your payment arrived after the hold had run out, and someone else had taken the seats by then.",
  BOOKING_CANCELLED: "Your payment arrived after you had released the seats.",
  OFFER_OVER:
    "Your payment arrived after your time to buy this ticket was over, so you could no longer have it.",
  AMOUNT_MISMATCH:
    "The amount that was charged did not match this booking, so we did not accept it.",
};

/** For someone who paid but could not get the seats. */
export function paymentRefundedEmail(refund: PaymentRefundedEmail) {
  return {
    subject: `Your payment for ${refund.eventTitle} is being refunded`,
    ...noticeEmailBody({
      name: refund.name,
      intro: `We could not give you tickets for ${refund.eventTitle}. ${REASONS[refund.reason]}`,
      highlight: "You get everything you paid back",
      details: "You do not have to do anything. The money goes back to the way you paid.",
      link: { url: refund.bookingUrl, label: "See your booking" },
    }),
  };
}
