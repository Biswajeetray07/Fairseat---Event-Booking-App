export type BookingStatus = "PENDING" | "CONFIRMED" | "EXPIRED" | "CANCELLED";

export interface BookedSeat {
  id: number;
  section: string;
  rowLabel: string;
  number: number;
  /** The name of the price tier. */
  tier: string;
  /** What the seat cost when it was held, in the smallest unit of the currency. */
  price: number;
  /** Set once the ticket was returned and someone else has bought it. */
  refund: { status: RefundStatus; amount: number } | null;
}

/** DUE and SENDING both mean that the money is on its way back. */
export type RefundStatus = "DUE" | "SENDING" | "SUCCEEDED";

/** The whole payment goes back. */
export interface Refund {
  status: RefundStatus;
  amount: number;
  reason: "SEATS_LOST" | "BOOKING_CANCELLED" | "AMOUNT_MISMATCH" | "OFFER_OVER";
}

export interface Payment {
  /** PENDING: a checkout page exists, and the buyer may or may not have paid on it yet. */
  status: "CREATED" | "PENDING" | "SUCCEEDED" | "FAILED";
  refund: Refund | null;
}

/** What starting a payment returns. */
export interface Checkout {
  /** The payment provider's page, where the buyer pays. */
  checkoutUrl: string | null;
}

/** Seats that one person holds or has bought for one event. */
export interface Booking {
  id: string;
  status: BookingStatus;
  total: number;
  currency: string;
  /** When the hold runs out. Only matters while the status is PENDING. */
  expiresAt: string;
  /** The payment page can be opened until then. */
  payBefore: string;
  event: {
    id: string;
    title: string;
    venue: string;
    city: string;
    startsAt: string;
    /** Of the venue, for example "Asia/Kolkata". */
    timeZone: string;
  };
  seats: BookedSeat[];
  /** True for a ticket that someone else returned. */
  fromWaitlist: boolean;
  /** Null until the buyer starts to pay. */
  payment: Payment | null;
}
