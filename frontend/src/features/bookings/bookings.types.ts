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
}

/** Seats that one person holds or has bought for one event. */
export interface Booking {
  id: string;
  status: BookingStatus;
  total: number;
  currency: string;
  /** When the hold runs out. Only matters while the status is PENDING. */
  expiresAt: string;
  event: { id: string; title: string; venue: string; city: string; startsAt: string };
  seats: BookedSeat[];
}
