export interface TicketSeat {
  section: string;
  rowLabel: string;
  number: number;
  /** The name of the price tier. */
  tier: string;
}

/** A ticket that let someone in. Dates arrive as ISO strings. */
export interface CheckedInTicket extends TicketSeat {
  checkedInAt: string;
}

export interface CheckInResult extends CheckedInTicket {
  /** Seats that the same person has an unused ticket for. They can all come in with this scan. */
  others: TicketSeat[];
}

export interface CheckInProgress {
  opensAt: string;
  /** How many tickets are valid for the event, used or not. */
  ticketCount: number;
  checkedInCount: number;
}

export interface Scan {
  /** What the QR code says, or the code that was typed. */
  code: string;
  /** A new one for every scan, so the server can tell a repeated request from a second guest. */
  checkInId: string;
}
