import { formatMoney } from "../../lib/money.js";
import { noticeEmailBody } from "./notice.template.js";

export interface TicketOfferEmail {
  name: string;
  eventTitle: string;
  eventUrl: string;
  /** For example "Balcony, row C, seat 7". */
  seat: string;
  /** In the smallest unit of the currency (paise for INR). */
  price: number;
  currency: string;
  minutesLeft: number;
}

/** For the next person on the waitlist. */
export function ticketOfferEmail(offer: TicketOfferEmail) {
  const { name, eventTitle, eventUrl, seat, price, currency, minutesLeft } = offer;
  const minutes = minutesLeft === 1 ? "1 minute" : `${minutesLeft} minutes`;

  return {
    subject: `A ticket for ${eventTitle} is waiting for you`,
    ...noticeEmailBody({
      name,
      intro: `Someone returned a ticket for ${eventTitle}, and you are next on the waitlist.`,
      highlight: `${seat}, for ${formatMoney(price, currency)}`,
      details: `You have about ${minutes} to buy it. After that, it goes to the next person and you lose your place on the waitlist.`,
      link: { url: eventUrl, label: "See the ticket" },
      note: "If you do not want it, say no on the page of the event. You then keep your place.",
    }),
  };
}
