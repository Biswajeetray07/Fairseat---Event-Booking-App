import type {
  BookingStatus,
  PaymentStatus,
  RefundReason,
  RefundStatus,
} from "../../generated/prisma/client.js";
import { MIN_TIME_LEFT_MS } from "../payments/payments.constants.js";
import type { BookingRecord } from "./bookings.repository.js";

/** Prices are in the smallest unit of the currency (paise for INR). */
export interface BookingDTO {
  id: string;
  status: BookingStatus;
  total: number;
  currency: string;
  /** When the hold runs out. Only matters while the status is PENDING. */
  expiresAt: Date;
  /** The payment page can be opened until then, a minute before the hold runs out. */
  payBefore: Date;
  createdAt: Date;
  event: {
    id: string;
    title: string;
    venue: string;
    city: string;
    startsAt: Date;
    timeZone: string;
  };
  seats: {
    id: number;
    section: string;
    rowLabel: string;
    number: number;
    tier: string;
    price: number;
    /** Set once the ticket was returned and someone else has bought it. */
    refund: { status: RefundStatus; amount: number } | null;
  }[];
  /** True for a ticket that someone else returned. It ends together with the offer. */
  fromWaitlist: boolean;
  /** Null until the buyer starts to pay. */
  payment: {
    status: PaymentStatus;
    checkoutUrl: string | null;
    /** Only if the whole payment goes back. */
    refund: { status: RefundStatus; amount: number; reason: RefundReason } | null;
  } | null;
}

export function toBookingDTO(booking: BookingRecord, now = new Date()): BookingDTO {
  // Nothing updates the booking at the moment its hold runs out
  const holdRanOut = booking.status === "PENDING" && booking.expiresAt <= now;
  const { payment } = booking;

  return {
    id: booking.id,
    status: holdRanOut ? "EXPIRED" : booking.status,
    total: booking.total,
    currency: booking.seats[0].seat.tier.currency,
    expiresAt: booking.expiresAt,
    payBefore: new Date(booking.expiresAt.getTime() - MIN_TIME_LEFT_MS),
    createdAt: booking.createdAt,
    event: booking.event,
    seats: booking.seats.map(({ price, seat, ticket }) => ({
      id: seat.id,
      section: seat.section,
      rowLabel: seat.rowLabel,
      number: seat.number,
      tier: seat.tier.name,
      price,
      refund: ticket?.refund ?? null,
    })),
    fromWaitlist: booking.returnOffer !== null,
    payment: payment && {
      status: payment.status,
      checkoutUrl: payment.checkoutUrl,
      refund: payment.refunds[0] ?? null,
    },
  };
}
