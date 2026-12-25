import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import { isActiveHold, statusLabel } from "./booking-status";
import { headingOf, viewOf } from "./booking-view";
import type { BookedSeat, Booking, Payment } from "./bookings.types";
import { describeHoldProblem } from "./hold-problems";

const NOW = Date.parse("2027-03-14T12:00:00Z");
const AFTER_THE_HOLD = NOW + 10 * 60_000;

const SEAT: BookedSeat = {
  id: 1,
  section: "Floor",
  rowLabel: "A",
  number: 1,
  tier: "Gold",
  price: 150_000,
  refund: null,
};

function booking(changes: Partial<Booking> = {}): Booking {
  return {
    id: "b1",
    status: "PENDING",
    total: 150_000,
    currency: "INR",
    expiresAt: new Date(AFTER_THE_HOLD).toISOString(),
    payBefore: new Date(AFTER_THE_HOLD).toISOString(),
    event: {
      id: "e1",
      title: "Open Air Night",
      venue: "City Hall",
      city: "Mumbai",
      startsAt: "2027-04-01T13:30:00.000Z",
      timeZone: "Asia/Kolkata",
    },
    seats: [SEAT],
    fromWaitlist: false,
    payment: null,
    ...changes,
  };
}

const STARTED: Payment = { status: "PENDING", refund: null };
const REFUNDED: Payment = {
  status: "SUCCEEDED",
  refund: { status: "SUCCEEDED", amount: 150_000, reason: "SEATS_LOST" },
};

describe("a hold", () => {
  it("ends the moment its time is up, before the server says so", () => {
    expect(isActiveHold(booking(), AFTER_THE_HOLD - 1)).toBe(true);
    expect(isActiveHold(booking(), AFTER_THE_HOLD)).toBe(false);
    expect(statusLabel(booking(), AFTER_THE_HOLD).text).toBe("Hold ran out");
  });
});

describe("the page of a booking", () => {
  it("goes from paying to confirming to confirmed", () => {
    expect(viewOf(booking(), NOW, false)).toBe("pay");
    expect(viewOf(booking({ payment: STARTED }), NOW, true)).toBe("confirming");
    expect(viewOf(booking({ status: "CONFIRMED" }), NOW, true)).toBe("confirmed");
  });

  it("keeps waiting for the payment after the hold has run out", () => {
    expect(viewOf(booking({ payment: STARTED }), AFTER_THE_HOLD, true)).toBe("confirming");
  });

  it("never says that nothing was charged if the buyer may have paid", () => {
    const unclear = booking({ payment: STARTED });
    const view = viewOf(unclear, AFTER_THE_HOLD, false);
    expect(view).toBe("ended");
    expect(headingOf(unclear, view, false).text).not.toContain("Nothing was charged.");
    expect(headingOf(booking(), view, false).text).toContain("Nothing was charged.");
  });

  it("says why the money went back", () => {
    const lost = booking({ status: "EXPIRED", payment: REFUNDED });
    const view = viewOf(lost, AFTER_THE_HOLD, false);
    expect(view).toBe("refunded");
    expect(headingOf(lost, view, false).text).toContain("₹1,500 has been sent back to you");
    expect(statusLabel(lost, AFTER_THE_HOLD).text).toBe("Refunded");
  });
});

describe("a hold that did not work", () => {
  it("knows which seats are gone", () => {
    const error = new ApiError("Taken", 409, "SEAT_TAKEN", { seatIds: [4, 5, "6"] });
    expect(describeHoldProblem(error).takenSeatIds).toEqual([4, 5]);
  });

  it("links to the seats that the visitor already holds", () => {
    const error = new ApiError("Hold", 409, "ACTIVE_HOLD_EXISTS", { bookingId: "b1" });
    expect(describeHoldProblem(error)).toMatchObject({ bookingId: "b1", takenSeatIds: [] });
  });

  it("falls back to the message of the server", () => {
    const paused = new ApiError("Sales are paused.", 403, "SALES_PAUSED");
    expect(describeHoldProblem(paused).message).toBe("Sales are paused.");
    expect(describeHoldProblem("?").message).toContain("Something went wrong");
  });
});
