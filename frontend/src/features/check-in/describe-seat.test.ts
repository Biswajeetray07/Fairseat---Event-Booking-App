import { describe, expect, it } from "vitest";
import { describeSeat, describeSeats } from "./describe-seat";

const seat = (section: string, rowLabel: string, number: number) => ({
  section,
  rowLabel,
  number,
  tier: "Gold",
});

describe("what the person at the door reads", () => {
  it("names one seat in full", () => {
    expect(describeSeat(seat("Balcony", "C", 7))).toBe("Balcony, row C, seat 7. Gold.");
  });

  it("puts the seats of a group together by section", () => {
    const group = [seat("Balcony", "C", 7), seat("Floor", "A", 1), seat("Balcony", "C", 8)];
    expect(describeSeats(group)).toBe("Balcony, seats C7 and C8. Floor, seat A1.");
  });
});
