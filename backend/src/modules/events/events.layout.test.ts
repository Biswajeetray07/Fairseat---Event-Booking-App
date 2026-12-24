import { describe, expect, it } from "vitest";
import { buildLayout, rowLabel } from "./events.layout.js";

describe("rowLabel", () => {
  it.each([
    [0, "A"],
    [25, "Z"],
    [26, "AA"],
    [51, "AZ"],
    [52, "BA"],
    [99, "CV"],
  ])("turns %i into %s", (index, label) => {
    expect(rowLabel(index)).toBe(label);
  });
});

describe("buildLayout", () => {
  it("creates every seat in every section, linked to the right price tier", () => {
    const { tiers, seats } = buildLayout("event-1", {
      priceTiers: [
        { name: "Gold", price: 300_000 },
        { name: "Silver", price: 150_000 },
      ],
      sections: [
        { name: "Front", tier: "Gold", rows: 1, seatsPerRow: 2 },
        { name: "Back", tier: "Silver", rows: 2, seatsPerRow: 2 },
      ],
    });
    const tierName = new Map(tiers.map((tier) => [tier.id, tier.name]));

    expect(
      seats.map((s) => `${s.section} ${s.rowLabel}${s.number} ${tierName.get(s.tierId)}`),
    ).toEqual([
      "Front A1 Gold",
      "Front A2 Gold",
      "Back A1 Silver",
      "Back A2 Silver",
      "Back B1 Silver",
      "Back B2 Silver",
    ]);
  });
});
