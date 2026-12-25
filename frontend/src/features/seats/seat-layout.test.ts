import { describe, expect, it } from "vitest";
import { buildSections, neighbourSeat, seatsLeftAt, seatStatusAt } from "./seat-layout";
import type { Seat, SeatStatus } from "./seats.types";

const NOW = Date.parse("2027-03-14T12:00:00Z");
const IN_A_MINUTE = new Date(NOW + 60_000).toISOString();

function seat(id: number, changes: Partial<Seat> = {}): Seat {
  return {
    id,
    status: "AVAILABLE",
    holdExpiresAt: null,
    version: 0,
    tierId: "gold",
    section: "Floor",
    rowLabel: "A",
    number: id,
    ...changes,
  };
}

const withStatus = (id: number, status: SeatStatus) =>
  seat(id, { status, holdExpiresAt: status === "HELD" ? IN_A_MINUTE : null });

describe("buildSections", () => {
  it("sorts seats into sections and rows", () => {
    const sections = buildSections([
      seat(1),
      seat(2),
      seat(3, { rowLabel: "B" }),
      // The same row letter in another section is another row
      seat(4, { section: "Balcony", rowLabel: "B", tierId: "silver" }),
    ]);
    expect(sections.map(({ name, tierId, seatIds }) => ({ name, tierId, seatIds }))).toEqual([
      { name: "Floor", tierId: "gold", seatIds: [1, 2, 3] },
      { name: "Balcony", tierId: "silver", seatIds: [4] },
    ]);
    expect(sections[0].rows).toEqual([
      { label: "A", seatIds: [1, 2] },
      { label: "B", seatIds: [3] },
    ]);
  });
});

describe("what is left", () => {
  it("counts a seat as free the moment its hold runs out", () => {
    const held = withStatus(1, "HELD");
    expect(seatStatusAt(held, NOW)).toBe("HELD");
    expect(seatStatusAt(held, NOW + 60_000)).toBe("AVAILABLE");
  });

  it("tells seats that can come back from seats that are gone", () => {
    const sold = withStatus(1, "SOLD");
    const held = withStatus(2, "HELD");
    expect(seatsLeftAt([sold, held, withStatus(3, "AVAILABLE")], NOW)).toBe("FREE");
    expect(seatsLeftAt([sold, held], NOW)).toBe("ALL_HELD");
    expect(seatsLeftAt([sold, held], NOW + 60_000)).toBe("FREE");
    expect(seatsLeftAt([sold], NOW)).toBe("SOLD_OUT");
  });
});

describe("moving through the seats with the keyboard", () => {
  const rows = [
    { label: "A", seatIds: [1, 2, 3, 4] },
    { label: "B", seatIds: [5, 6] },
  ];

  it("follows the arrow keys, Home and End", () => {
    expect(neighbourSeat("ArrowRight", { row: 0, column: 0 }, rows)).toEqual({ row: 0, column: 1 });
    expect(neighbourSeat("End", { row: 0, column: 1 }, rows)).toEqual({ row: 0, column: 3 });
    expect(neighbourSeat("Home", { row: 0, column: 3 }, rows)).toEqual({ row: 0, column: 0 });
  });

  it("goes to the last seat of a shorter row", () => {
    expect(neighbourSeat("ArrowDown", { row: 0, column: 3 }, rows)).toEqual({ row: 1, column: 1 });
  });

  it("stays where it is at the edges, and for other keys", () => {
    expect(neighbourSeat("ArrowLeft", { row: 0, column: 0 }, rows)).toBeNull();
    expect(neighbourSeat("ArrowUp", { row: 0, column: 0 }, rows)).toBeNull();
    expect(neighbourSeat("ArrowRight", { row: 1, column: 1 }, rows)).toBeNull();
    expect(neighbourSeat("a", { row: 0, column: 0 }, rows)).toBeNull();
  });
});
