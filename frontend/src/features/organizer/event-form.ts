import { serverFieldErrors } from "../../lib/api-errors";
import { fromLocalInput, OWN_TIME_ZONE, toLocalInput } from "../../lib/time-zone";
import type { EventCategory } from "../events/events.types";
import type { EventInput, OwnEventDetail } from "./organizer.types";

// What the organizer has typed into the event form, how it is checked, and how it turns into
// a request. The rules are the same as the API's, checked here first so mistakes show at once.

export const MAX_SEATS = 5000;
export const MAX_TIERS = 10;
export const MAX_SECTIONS = 50;

/** Every value is kept as typed. `key` only tells the rows of the form apart. */
export interface TierDraft {
  key: string;
  name: string;
  /** In whole rupees, with up to two decimals. */
  price: string;
}

export interface SectionDraft {
  key: string;
  name: string;
  /** The key of one of the tiers, so renaming a tier does not break the link. */
  tierKey: string;
  rows: string;
  seatsPerRow: string;
}

export interface EventDraft {
  title: string;
  description: string;
  category: EventCategory;
  venue: string;
  city: string;
  timeZone: string;
  /** Both are in the format of a "datetime-local" input, as the clocks at the venue show them. */
  startsAt: string;
  salesOpenAt: string;
  ticketLimit: string;
  tiers: TierDraft[];
  sections: SectionDraft[];
}

/** One message per field that is wrong. Fields of a row are named like "tier:<key>:price". */
export type DraftErrors = Record<string, string>;

export function newTier(): TierDraft {
  return { key: crypto.randomUUID(), name: "", price: "" };
}

export function newSection(tierKey: string): SectionDraft {
  return { key: crypto.randomUUID(), name: "", tierKey, rows: "", seatsPerRow: "" };
}

function startingLayout(): Pick<EventDraft, "tiers" | "sections"> {
  const tier = newTier();
  return { tiers: [tier], sections: [newSection(tier.key)] };
}

export function emptyDraft(): EventDraft {
  return {
    title: "",
    description: "",
    category: "CONCERT",
    venue: "",
    city: "",
    timeZone: OWN_TIME_ZONE,
    startsAt: "",
    salesOpenAt: "",
    ticketLimit: "5",
    ...startingLayout(),
  };
}

/** For changing a draft. The API does not send the old sections, so the layout starts empty. */
export function draftFrom(event: OwnEventDetail): EventDraft {
  return {
    title: event.title,
    description: event.description,
    category: event.category,
    venue: event.venue,
    city: event.city,
    timeZone: event.timeZone,
    startsAt: toLocalInput(event.startsAt, event.timeZone),
    salesOpenAt: toLocalInput(event.salesOpenAt, event.timeZone),
    ticketLimit: String(event.ticketLimit),
    ...startingLayout(),
  };
}

/** A whole number in the range, or null. */
function wholeNumber(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}

/** Rupees as typed, turned into paise. Null if it is not a price the API accepts. */
function priceInPaise(text: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(text.trim())) return null;
  const paise = Math.round(Number(text) * 100);
  return paise >= 100 && paise <= 10_000_000 ? paise : null;
}

export function seatsIn(section: SectionDraft): number {
  return (wholeNumber(section.rows, 1, 100) ?? 0) * (wholeNumber(section.seatsPerRow, 1, 100) ?? 0);
}

export function seatTotal(sections: SectionDraft[]): number {
  return sections.reduce((total, section) => total + seatsIn(section), 0);
}

function lengthError(text: string, min: number, max: number): string | undefined {
  const { length } = text.trim();
  if (length < min) return min === 1 ? "This cannot be empty" : `Use at least ${min} characters`;
  if (length > max) return `Use at most ${max} characters`;
}

/** Names that appear more than once, ignoring capitals. */
function repeatedNames(names: string[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const name of names.map((text) => text.trim().toLowerCase())) {
    if (seen.has(name)) repeated.add(name);
    seen.add(name);
  }
  return repeated;
}

export function validateDetails(draft: EventDraft, now: number): DraftErrors {
  const errors: DraftErrors = {};
  const check = (field: string, error: string | undefined | false) => {
    if (error) errors[field] = error;
  };

  check("title", lengthError(draft.title, 3, 120));
  check("venue", lengthError(draft.venue, 2, 120));
  check("city", lengthError(draft.city, 2, 80));
  check("description", lengthError(draft.description, 0, 5000));
  check(
    "ticketLimit",
    wholeNumber(draft.ticketLimit, 1, 10) === null && "Enter a whole number from 1 to 10",
  );

  const startsAt = fromLocalInput(draft.startsAt, draft.timeZone);
  const salesOpenAt = fromLocalInput(draft.salesOpenAt, draft.timeZone);
  if (Number.isNaN(startsAt)) errors.startsAt = "Choose a date and time";
  else if (startsAt <= now) errors.startsAt = "The event must start in the future";
  if (Number.isNaN(salesOpenAt)) errors.salesOpenAt = "Choose a date and time";
  else if (salesOpenAt >= startsAt) errors.salesOpenAt = "Sales must open before the event starts";

  return errors;
}

export function validateLayout({ tiers, sections }: EventDraft): DraftErrors {
  const errors: DraftErrors = {};
  const repeatedTiers = repeatedNames(tiers.map((tier) => tier.name));
  const repeatedSections = repeatedNames(sections.map((section) => section.name));

  for (const tier of tiers) {
    const nameError =
      lengthError(tier.name, 1, 40) ??
      (repeatedTiers.has(tier.name.trim().toLowerCase()) ? "Two tiers have this name" : undefined);
    if (nameError) errors[`tier:${tier.key}:name`] = nameError;
    if (priceInPaise(tier.price) === null) {
      errors[`tier:${tier.key}:price`] = "Enter a price from 1 to 100000 rupees";
    }
  }

  for (const section of sections) {
    const nameError =
      lengthError(section.name, 1, 40) ??
      (repeatedSections.has(section.name.trim().toLowerCase())
        ? "Two sections have this name"
        : undefined);
    if (nameError) errors[`section:${section.key}:name`] = nameError;
    if (wholeNumber(section.rows, 1, 100) === null) {
      errors[`section:${section.key}:rows`] = "From 1 to 100";
    }
    if (wholeNumber(section.seatsPerRow, 1, 100) === null) {
      errors[`section:${section.key}:seatsPerRow`] = "From 1 to 100";
    }
  }

  if (seatTotal(sections) > MAX_SEATS) {
    errors.layout = `An event can have at most ${MAX_SEATS} seats. Make a section smaller.`;
  }
  return errors;
}

/** Call this only for a draft that has passed the checks above. */
export function toEventInput(draft: EventDraft, includeLayout: boolean): EventInput {
  const input: EventInput = {
    title: draft.title.trim(),
    description: draft.description.trim(),
    category: draft.category,
    venue: draft.venue.trim(),
    city: draft.city.trim(),
    timeZone: draft.timeZone,
    // Turns the time at the venue into an exact moment
    startsAt: new Date(fromLocalInput(draft.startsAt, draft.timeZone)).toISOString(),
    salesOpenAt: new Date(fromLocalInput(draft.salesOpenAt, draft.timeZone)).toISOString(),
    ticketLimit: Number(draft.ticketLimit),
  };
  if (!includeLayout) return input;

  const tierNames = new Map(draft.tiers.map((tier) => [tier.key, tier.name.trim()]));
  input.layout = {
    priceTiers: draft.tiers.map((tier) => ({
      name: tier.name.trim(),
      price: priceInPaise(tier.price) ?? 0,
    })),
    sections: draft.sections.map((section) => ({
      name: section.name.trim(),
      tier: tierNames.get(section.tierKey) ?? "",
      rows: Number(section.rows),
      seatsPerRow: Number(section.seatsPerRow),
    })),
  };
  return input;
}

/** Errors that the API found. Problems with the seat layout are shown as one message. */
export function draftErrorsFromServer(error: unknown): DraftErrors {
  const errors: DraftErrors = {};
  for (const [field, message] of Object.entries(serverFieldErrors(error))) {
    errors[field.startsWith("layout") ? "layout" : field] = message;
  }
  return errors;
}
