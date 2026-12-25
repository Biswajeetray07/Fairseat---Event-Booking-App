import { describe, expect, it } from "vitest";
import { splitTickets } from "./ticket-groups";
import type { Ticket } from "./tickets.types";

const NOW = Date.parse("2027-03-14T12:00:00Z");
const HOUR_MS = 60 * 60_000;

function ticket(id: string, eventId: string, startsInHours: number): Ticket {
  return {
    id,
    event: {
      id: eventId,
      title: eventId,
      venue: "City Hall",
      city: "Mumbai",
      startsAt: new Date(NOW + startsInHours * HOUR_MS).toISOString(),
      timeZone: "Asia/Kolkata",
    },
    section: "Floor",
    rowLabel: "A",
    number: 1,
    tier: "Gold",
    price: 150_000,
    currency: "INR",
    qrCode: "",
    manualCode: "",
    checkedInAt: null,
    share: null,
    isListed: false,
  };
}

const idsOf = (groups: Ticket[][]) => groups.map((group) => group.map(({ id }) => id));

describe("splitTickets", () => {
  it("keeps the tickets of an event together, and puts past events last", () => {
    const { upcoming, past } = splitTickets(
      [
        ticket("1", "long-ago", -500),
        ticket("2", "last-week", -170),
        ticket("3", "tonight", 7),
        ticket("4", "tonight", 7),
        ticket("5", "next-month", 700),
      ],
      NOW,
    );
    expect(idsOf(upcoming)).toEqual([["3", "4"], ["5"]]);
    expect(idsOf(past)).toEqual([["2"], ["1"]]);
  });

  it("keeps an event on top while it is still going on", () => {
    const { upcoming, past } = splitTickets([ticket("1", "now", -3)], NOW);
    expect(upcoming).toHaveLength(1);
    expect(past).toHaveLength(0);
  });
});
