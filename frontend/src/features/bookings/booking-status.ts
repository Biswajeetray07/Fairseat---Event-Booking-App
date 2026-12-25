import { formatMoney } from "../../lib/format";
import type { Booking, BookingStatus, Refund } from "./bookings.types";

/** A hold counts as run out the moment its time is up, before the server says so. */
export function statusAt(booking: Booking, now: number): BookingStatus {
  const hasRunOut = booking.status === "PENDING" && Date.parse(booking.expiresAt) <= now;
  return hasRunOut ? "EXPIRED" : booking.status;
}

/** True while the booking still holds its seats and waits to be paid. */
export function isActiveHold(booking: Booking, now: number): boolean {
  return statusAt(booking, now) === "PENDING";
}

interface StatusLabel {
  text: string;
  tone: "neutral" | "warning" | "success";
}

/** A few words about where a booking stands, for lists. */
export function statusLabel(booking: Booking, now: number): StatusLabel {
  const refund = booking.payment?.refund;
  if (refund) {
    return refund.status === "SUCCEEDED"
      ? { text: "Refunded", tone: "neutral" }
      : { text: "Refund on its way", tone: "warning" };
  }

  switch (statusAt(booking, now)) {
    case "CONFIRMED":
      return booking.seats.every((seat) => seat.refund)
        ? { text: "Returned", tone: "neutral" }
        : { text: "Confirmed", tone: "success" };
    case "PENDING":
      return { text: "Held, waiting for payment", tone: "warning" };
    case "EXPIRED":
      return { text: "Hold ran out", tone: "neutral" };
    case "CANCELLED":
      return { text: "Released", tone: "neutral" };
  }
}

const REFUND_REASONS: Record<Refund["reason"], string> = {
  SEATS_LOST:
    "Your payment arrived after the hold had run out, and someone else had taken the seats by then.",
  BOOKING_CANCELLED: "Your payment arrived after you had released the seats.",
  OFFER_OVER:
    "Your payment arrived after your time to buy this ticket was over, so you could no longer have it.",
  AMOUNT_MISMATCH:
    "The amount that was charged did not match this booking, so we did not accept it.",
};

/** Why a payment was refunded, and whether the money has been sent back yet. */
export function describeRefund(refund: Refund, currency: string): { title: string; text: string } {
  const amount = formatMoney(refund.amount, currency);
  return refund.status === "SUCCEEDED"
    ? {
        title: "Your payment was refunded",
        text: `${REFUND_REASONS[refund.reason]} The full ${amount} has been sent back to you.`,
      }
    : {
        title: "Your refund is on its way",
        text: `${REFUND_REASONS[refund.reason]} The full ${amount} is being sent back to you. This page updates by itself.`,
      };
}
