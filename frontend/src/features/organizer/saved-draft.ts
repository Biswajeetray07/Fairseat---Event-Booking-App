import type { EventDraft } from "./event-form";

// Keeps what an organizer has typed into the form for a new event, so a refresh or a new sign in
// does not cost them their work. It stays in this browser tab, and each account has its own.

const storageKey = (userId: string) => `fairseat.event-draft.${userId}`;

const TEXT_FIELDS = [
  "title",
  "description",
  "category",
  "venue",
  "city",
  "timeZone",
  "startsAt",
  "salesOpenAt",
  "ticketLimit",
] satisfies (keyof EventDraft)[];

function hasTexts(value: unknown, fields: string[]): boolean {
  if (typeof value !== "object" || value === null) return false;
  const texts = value as Record<string, unknown>;
  return fields.every((field) => typeof texts[field] === "string");
}

function isListOf(value: unknown, fields: string[]): boolean {
  return Array.isArray(value) && value.length > 0 && value.every((item) => hasTexts(item, fields));
}

/** An older version of the app may have saved something else. */
function isEventDraft(value: unknown): value is EventDraft {
  if (!hasTexts(value, TEXT_FIELDS)) return false;
  const { tiers, sections } = value as Record<string, unknown>;
  return (
    isListOf(tiers, ["key", "name", "price"]) &&
    isListOf(sections, ["key", "name", "tierKey", "rows", "seatsPerRow"])
  );
}

export function saveDraft(userId: string, draft: EventDraft): void {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify(draft));
  } catch {
    // Storage is full or blocked. The form itself still works.
  }
}

export function loadSavedDraft(userId: string): EventDraft | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? "null");
    return isEventDraft(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearSavedDraft(userId: string): void {
  try {
    sessionStorage.removeItem(storageKey(userId));
  } catch {
    // Storage is blocked, so there is nothing to remove
  }
}
