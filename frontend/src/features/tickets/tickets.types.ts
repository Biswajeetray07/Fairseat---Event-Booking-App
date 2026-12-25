/** One seat at one event. Dates arrive as ISO strings. */
export interface Ticket {
  id: string;
  event: { id: string; title: string; venue: string; city: string; startsAt: string };
  section: string;
  rowLabel: string;
  number: number;
  /** The name of the price tier. */
  tier: string;
  /** In the smallest unit of the currency (paise for INR). */
  price: number;
  currency: string;
  /** The text to show as a QR code. The server signs it, so it cannot be made up. */
  qrCode: string;
  /** Set while a friend can claim this ticket with a link. */
  share: { expiresAt: string } | null;
}

export interface ShareLink {
  /** Only the answer to creating it has the link. The server does not store it. */
  url: string;
  expiresAt: string;
}

/** What someone with a link sees before they claim the ticket. */
export interface SharedTicket {
  event: Ticket["event"];
  section: string;
  rowLabel: string;
  number: number;
  tier: string;
  expiresAt: string;
}
