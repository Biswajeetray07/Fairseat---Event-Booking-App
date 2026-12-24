// Remembers the seats a visitor picked while they go away to sign in, so the same seats are
// picked again when they come back to the event.

const key = (eventId: string) => `fairseat.selection.${eventId}`;

export function saveSelection(eventId: string, seatIds: number[]): void {
  sessionStorage.setItem(key(eventId), JSON.stringify(seatIds));
}

export function loadSavedSelection(eventId: string): number[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key(eventId)) ?? "[]");
    return Array.isArray(value) ? value.filter((id) => typeof id === "number") : [];
  } catch {
    return [];
  }
}

export function clearSavedSelection(eventId: string): void {
  sessionStorage.removeItem(key(eventId));
}
