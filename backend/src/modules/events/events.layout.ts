import { randomUUID } from "node:crypto";
import type { EventLayout } from "./events.validator.js";

/** 0 is A, 25 is Z, 26 is AA, like the columns of a spreadsheet. */
export function rowLabel(index: number): string {
  let label = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
  }
  return label;
}

/** Turns the organizer's layout into price tier and seat rows, ready to save. */
export function buildLayout(eventId: string, { priceTiers, sections }: EventLayout) {
  const tiers = priceTiers.map(({ name, price }) => ({ id: randomUUID(), eventId, name, price }));
  const tierIds = new Map(tiers.map((tier) => [tier.name, tier.id]));

  const seats = sections.flatMap((section) => {
    const tierId = tierIds.get(section.tier);
    if (!tierId) throw new Error(`Unknown price tier: ${section.tier}`);

    return Array.from({ length: section.rows * section.seatsPerRow }, (_, index) => ({
      eventId,
      tierId,
      section: section.name,
      rowLabel: rowLabel(Math.floor(index / section.seatsPerRow)),
      number: (index % section.seatsPerRow) + 1,
    }));
  });

  return { tiers, seats };
}
