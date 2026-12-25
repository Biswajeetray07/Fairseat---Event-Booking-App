/** One seat at one event. Dates arrive as ISO strings. */
export interface Ticket {
  id: string;
  event: {
    id: string;
    title: string;
    venue: string;
    city: string;
    startsAt: string;
    /** Of the venue, for example "Asia/Kolkata". */
    timeZone: string;
  };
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
  /** 16 characters to read out at the door if the QR code cannot be scanned. */
  manualCode: string;
  /** Set once someone has come in with this ticket. */
  checkedInAt: string | null;
  /** Set while a friend can claim this ticket with a link. */
  share: { expiresAt: string } | null;
  /** On offer for the waitlist. It cannot be shared at the same time. */
  isListed: boolean;
}

export interface TicketReturn {
  status:
    | "NOT_LISTED"
    /** On offer. The ticket stays valid until someone has paid for it. */
    | "LISTED"
    /** A friend gave them the ticket, so the refund would go to someone else. */
    | "NOT_THE_BUYER"
    /** It is too late to return it. */
    | "CLOSED";
  closesAt: string;
  /** Set while someone from the waitlist is deciding. */
  offeredUntil: string | null;
  /** The seller wants it back. The person who is deciding is the last one who can buy it. */
  isEnding: boolean;
  /** Leaves out the owner of the ticket. */
  peopleWaiting: number;
  /** In the smallest unit of the currency (paise for INR). */
  refundAmount: number;
  currency: string;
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
