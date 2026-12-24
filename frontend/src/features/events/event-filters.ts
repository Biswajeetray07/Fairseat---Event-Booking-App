import { EVENT_CATEGORIES } from "./event-categories";
import type { EventCategory } from "./events.types";

/** The API refuses a longer search. */
export const MAX_SEARCH_LENGTH = 100;

/** The choices for how soon an event should start, in days from now. */
export const DAY_CHOICES = [7, 30, 90];

/** What the visitor is looking for. Null means that anything goes. */
export interface EventFilters {
  search: string;
  category: EventCategory | null;
  withinDays: number | null;
}

export const NO_FILTERS: EventFilters = { search: "", category: null, withinDays: null };

export function hasFilters({ search, category, withinDays }: EventFilters): boolean {
  return search !== "" || category !== null || withinDays !== null;
}

function isCategory(value: string | null): value is EventCategory {
  return value !== null && Object.hasOwn(EVENT_CATEGORIES, value);
}

// ─── The address of the page ─────────────────────────────────────────────────
// The filters live in the address, so a search can be shared and survives a refresh and the
// back button. Anyone can type anything there, so values that make no sense are ignored.

export function readFilters(params: URLSearchParams): EventFilters {
  const category = params.get("category");
  const days = Number(params.get("days"));

  return {
    search: (params.get("q") ?? "").trim().slice(0, MAX_SEARCH_LENGTH),
    category: isCategory(category) ? category : null,
    withinDays: DAY_CHOICES.includes(days) ? days : null,
  };
}

export function writeFilters({ search, category, withinDays }: EventFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (search.trim()) params.set("q", search.trim());
  if (category) params.set("category", category);
  if (withinDays) params.set("days", String(withinDays));
  return params;
}
