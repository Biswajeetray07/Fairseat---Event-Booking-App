import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api";
import {
  draftErrorsFromServer,
  emptyDraft,
  seatTotal,
  toEventInput,
  validateDetails,
  validateLayout,
  type EventDraft,
} from "./event-form";
import { clearSavedDraft, loadSavedDraft, saveDraft } from "./saved-draft";

const NOW = Date.parse("2027-01-01T00:00:00Z");

/** A form that is filled in correctly. */
function filledDraft(changes: Partial<EventDraft> = {}): EventDraft {
  return {
    title: "  Open Air Night ",
    description: "",
    category: "CONCERT",
    venue: "City Hall",
    city: "London",
    timeZone: "Europe/London",
    startsAt: "2027-07-10T19:00",
    salesOpenAt: "2027-06-01T10:00",
    ticketLimit: "5",
    tiers: [{ key: "t1", name: "Gold", price: "1499.50" }],
    sections: [{ key: "s1", name: "Floor", tierKey: "t1", rows: "10", seatsPerRow: "20" }],
    ...changes,
  };
}

describe("the details of an event", () => {
  it("are fine when everything is filled in", () => {
    expect(validateDetails(filledDraft(), NOW)).toEqual({});
  });

  it("need a title, a venue, a city and both dates", () => {
    expect(Object.keys(validateDetails(emptyDraft(), NOW)).sort()).toEqual([
      "city",
      "salesOpenAt",
      "startsAt",
      "title",
      "venue",
    ]);
  });

  it("must start in the future, going by the clock at the venue", () => {
    // 19:00 in London is 18:00 UTC in summer
    const start = Date.parse("2027-07-10T18:00:00Z");
    expect(validateDetails(filledDraft(), start - 1)).toEqual({});
    expect(validateDetails(filledDraft(), start)).toHaveProperty("startsAt");
  });

  it("must open sales before the start", () => {
    const draft = filledDraft({ salesOpenAt: "2027-07-10T19:00" });
    expect(validateDetails(draft, NOW)).toHaveProperty("salesOpenAt");
  });
});

describe("the seats and prices", () => {
  it("are fine when every section and tier is complete", () => {
    expect(validateLayout(filledDraft())).toEqual({});
    expect(seatTotal(filledDraft().sections)).toBe(200);
  });

  it("refuse the same name twice, ignoring capitals and spaces", () => {
    const tiers = [
      { key: "t1", name: "Gold", price: "100" },
      { key: "t2", name: " gold", price: "200" },
    ];
    expect(Object.keys(validateLayout(filledDraft({ tiers })))).toEqual([
      "tier:t1:name",
      "tier:t2:name",
    ]);
  });

  it("refuse prices that are too low, too high or not a number", () => {
    for (const price of ["", "0", "0.99", "12.345", "100001", "-5", "1e3"]) {
      const tiers = [{ key: "t1", name: "Gold", price }];
      expect(validateLayout(filledDraft({ tiers })), price).toHaveProperty("tier:t1:price");
    }
  });

  it("refuse more seats than an event can have", () => {
    const section = { name: "Floor", tierKey: "t1", rows: "100", seatsPerRow: "50" };
    const sections = [
      { ...section, key: "s1" },
      { ...section, key: "s2", name: "Balcony", rows: "1", seatsPerRow: "1" },
    ];
    expect(validateLayout(filledDraft({ sections }))).toHaveProperty("layout");
  });
});

describe("the request", () => {
  it("has exact moments, prices in paise and the names of the tiers", () => {
    expect(toEventInput(filledDraft(), true)).toMatchObject({
      title: "Open Air Night",
      timeZone: "Europe/London",
      startsAt: "2027-07-10T18:00:00.000Z",
      salesOpenAt: "2027-06-01T09:00:00.000Z",
      ticketLimit: 5,
      layout: {
        priceTiers: [{ name: "Gold", price: 149_950 }],
        sections: [{ name: "Floor", tier: "Gold", rows: 10, seatsPerRow: 20 }],
      },
    });
  });

  it("leaves out the layout if it stays the same", () => {
    expect(toEventInput(filledDraft(), false)).not.toHaveProperty("layout");
  });

  it("shows errors of the server at the right field", () => {
    const error = new ApiError("Validation failed", 400, undefined, [
      { field: "title", message: "Too short" },
      { field: "layout.sections.0.rows", message: "Too many" },
    ]);
    expect(draftErrorsFromServer(error)).toEqual({ title: "Too short", layout: "Too many" });
  });
});

describe("a form that was not finished", () => {
  const stored = new Map<string, string>();

  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
  });

  it("is kept for its own account only, until it is cleared", () => {
    const draft = filledDraft();
    saveDraft("user-1", draft);
    expect(loadSavedDraft("user-1")).toEqual(draft);
    expect(loadSavedDraft("user-2")).toBeNull();
    clearSavedDraft("user-1");
    expect(loadSavedDraft("user-1")).toBeNull();
  });

  it("is ignored if it is damaged or from an older version", () => {
    saveDraft("user-1", filledDraft({ tiers: [] }));
    expect(loadSavedDraft("user-1")).toBeNull();
    for (const key of stored.keys()) stored.set(key, "{ broken");
    expect(loadSavedDraft("user-1")).toBeNull();
  });

  it("does no harm if storage is blocked", () => {
    const blocked = () => {
      throw new Error("Blocked");
    };
    vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
    saveDraft("user-1", filledDraft());
    expect(loadSavedDraft("user-1")).toBeNull();
    clearSavedDraft("user-1");
  });
});
