import { escapeHtml } from "../../lib/html.js";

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

function formatPrice(price: number, currency: string): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(price / 100);
}

export function ticketOfferEmail(offer: TicketOfferEmail) {
  const { name, eventTitle, eventUrl, seat, minutesLeft } = offer;
  const minutes = minutesLeft === 1 ? "1 minute" : `${minutesLeft} minutes`;
  const intro = `Someone returned a ticket for ${eventTitle}, and you are next on the waitlist.`;
  const ticket = `${seat}, for ${formatPrice(offer.price, offer.currency)}`;
  const deadline = `You have about ${minutes} to buy it. After that, it goes to the next person and you lose your place on the waitlist.`;
  const note = "If you do not want it, say no on the page of the event. You then keep your place.";

  const text = [`Hi ${name},`, intro, ticket, deadline, eventUrl, note, "FairSeat"].join("\n\n");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:16px;color:#1f2933">
    <p>Hi ${escapeHtml(name)},</p>
    <p>${escapeHtml(intro)}</p>
    <p style="font-size:20px;font-weight:bold">${escapeHtml(ticket)}</p>
    <p>${deadline}</p>
    <p><a href="${escapeHtml(eventUrl)}">See the ticket</a></p>
    <p style="color:#52606d">${note}</p>
    <p>FairSeat</p>
  </body>
</html>`;

  return { subject: `A ticket for ${eventTitle} is waiting for you`, text, html };
}
