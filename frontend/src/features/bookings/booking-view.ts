import { describeRefund, statusAt } from "./booking-status";
import type { Booking } from "./bookings.types";

/**
 * What the page of a booking is about right now:
 * - pay: the seats are held and waiting to be paid for
 * - confirming: the buyer came back after paying, and we wait to hear that from the provider
 * - confirmed: paid, and the seats are theirs, except for tickets that they returned later
 * - refunded: paid, but the money is going back
 * - ended: the hold ran out or was released, and no payment has arrived
 */
export type BookingView = "pay" | "confirming" | "confirmed" | "refunded" | "ended";

interface Heading {
  title: string;
  text: string;
}

/**
 * Their payment page was opened, and the provider has not told us yet how that ended. They may
 * have paid there without coming back, so we cannot say that nothing was charged.
 */
export function mayHavePaid({ payment }: Booking): boolean {
  return payment?.status === "PENDING";
}

export function viewOf(booking: Booking, now: number, hasJustPaid: boolean): BookingView {
  const status = statusAt(booking, now);
  if (status === "CONFIRMED") return "confirmed";
  if (booking.payment?.refund) return "refunded";
  if (hasJustPaid && mayHavePaid(booking)) return "confirming";
  return status === "PENDING" ? "pay" : "ended";
}

function confirmedHeading({ seats }: Booking): Heading {
  const returnedCount = seats.filter((seat) => seat.refund).length;
  if (returnedCount === seats.length) {
    return seats.length === 1
      ? {
          title: "You returned this ticket",
          text: "Someone from the waitlist bought it, and you get back what you paid.",
        }
      : {
          title: "You returned these tickets",
          text: "People from the waitlist bought them, and you get back what you paid.",
        };
  }
  return {
    title: seats.length === 1 ? "This seat is yours" : "These seats are yours",
    text:
      returnedCount > 0
        ? "Your payment is confirmed. You returned some of the tickets, and get back what you paid for them."
        : "Your payment is confirmed, and there is one ticket for each seat.",
  };
}

/** For seats that the buyer picked on the map. */
function seatsHeading(booking: Booking, view: BookingView, isHeld: boolean): Heading {
  const isReleased = booking.status === "CANCELLED";
  if (view === "pay") {
    return {
      title: "Your seats are held",
      text: mayHavePaid(booking)
        ? "Nobody else can take them until the time runs out. If you have already paid, wait a moment. This page updates by itself."
        : "Nobody else can take them until the time runs out. Nothing has been charged yet.",
    };
  }
  if (view === "confirming" && !isReleased) {
    return {
      title: "Confirming your payment",
      text: isHeld
        ? "This usually takes a few seconds, and this page updates by itself. Your seats stay held in the meantime."
        : "Your hold has run out. If your payment went through, you get your tickets if the seats are still free, and a full refund if they are not. This page updates by itself.",
    };
  }
  if (isReleased) {
    return {
      title: "You released these seats",
      text: mayHavePaid(booking)
        ? "They went back on sale right away. If you had already paid, you will get a full refund. This page updates by itself."
        : "They went back on sale right away. Nothing was charged.",
    };
  }
  return {
    title: "Your hold ran out",
    text: mayHavePaid(booking)
      ? "The 10 minutes are over, so these seats are back on sale. If you did not finish paying, nothing was charged. If you did, you get your tickets if the seats are still free, and a full refund if they are not. This page updates by itself."
      : "The 10 minutes are over, so these seats are back on sale. Nothing was charged. You can pick seats again if they are still free.",
  };
}

/** For a ticket that someone else returned. */
function returnedTicketHeading(booking: Booking, view: BookingView, isHeld: boolean): Heading {
  const isReleased = booking.status === "CANCELLED";
  if (view === "pay") {
    return {
      title: "This ticket is reserved for you",
      text: mayHavePaid(booking)
        ? "Pay before the time runs out, or it goes to the next person on the waitlist. If you have already paid, wait a moment. This page updates by itself."
        : "Pay before the time runs out, or it goes to the next person on the waitlist. Nothing has been charged yet.",
    };
  }
  if (view === "confirming" && !isReleased) {
    return {
      title: "Confirming your payment",
      text: isHeld
        ? "This usually takes a few seconds, and this page updates by itself. The ticket stays reserved for you in the meantime."
        : "Your time has run out. If your payment arrived in time, you get the ticket. If it came too late, you get a full refund. This page updates by itself.",
    };
  }
  if (isReleased) {
    return {
      title: "You passed this ticket on",
      text: mayHavePaid(booking)
        ? "It goes to the next person on the waitlist. If you had already paid, you will get a full refund. This page updates by itself."
        : "It goes to the next person on the waitlist. Nothing was charged.",
    };
  }
  return {
    title: "Your time ran out",
    text: mayHavePaid(booking)
      ? "The 10 minutes are over. If you did not finish paying, nothing was charged, and the ticket goes to the next person on the waitlist. If you paid in time, you get the ticket. If your payment came too late, you get a full refund. This page updates by itself."
      : "The 10 minutes are over, so the ticket goes to the next person on the waitlist. Nothing was charged. You can join the waitlist again at the back.",
  };
}

export function headingOf(booking: Booking, view: BookingView, isHeld: boolean): Heading {
  const refund = booking.payment?.refund;
  if (view === "refunded" && refund) return describeRefund(refund, booking.currency);
  if (view === "confirmed") return confirmedHeading(booking);
  return booking.fromWaitlist
    ? returnedTicketHeading(booking, view, isHeld)
    : seatsHeading(booking, view, isHeld);
}
