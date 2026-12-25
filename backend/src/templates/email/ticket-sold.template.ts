import { formatMoney } from "../../lib/money.js";
import { noticeEmailBody } from "./notice.template.js";

export interface TicketSoldEmail {
  name: string;
  eventTitle: string;
  bookingUrl: string;
  /** For example "Balcony, row C, seat 7". */
  seat: string;
  /** In the smallest unit of the currency (paise for INR). */
  refund: number;
  currency: string;
}

/** For the person who returned a ticket. */
export function ticketSoldEmail(sale: TicketSoldEmail) {
  return {
    subject: `Your ticket for ${sale.eventTitle} is sold`,
    ...noticeEmailBody({
      name: sale.name,
      intro: `Someone from the waitlist bought the ticket for ${sale.eventTitle} that you returned.`,
      highlight: `You get ${formatMoney(sale.refund, sale.currency)} back`,
      details: `It was for ${sale.seat}. That ticket and its QR code do not work any more. The money goes back to the way you paid.`,
      link: { url: sale.bookingUrl, label: "See your booking" },
    }),
  };
}
